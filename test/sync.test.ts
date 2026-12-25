import { home } from './home.ts';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cardStore } from '../src/core/cards.ts';
import { openFile } from '../src/server/sqlite.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { exportAll, exportForAnki, mergeAll } from '../src/core/backup.ts';
import { folderSync } from '../src/server/sync.ts';
import { talkStore } from '../src/core/talks.ts';
import { recordingsFolder } from '../src/server/recordings.ts';

ensureFolders();
const device = () => { const db = openFile(':memory:'); return { db, cards: cardStore(db), talks: talkStore(db, recordingsFolder), sync: folderSync(db) }; };
const later = () => new Promise(r => setTimeout(r, 5));
const talk = { topicId: null, sessionId: null, mode: 'talk' as const, prompt: 'x', round: 1, seconds: 10, spoken: 8, pauses: 0, transcript: 'hello' };

test('two devices end up the same, and the newest change wins', async () => {
  const dir = join(home, 'shared'), laptop = device(), desktop = device();
  mkdirSync(dir);
  for (const d of [laptop, desktop]) d.db.settings.set({ syncDir: dir });
  const card = laptop.cards.add({ front: 'You ask for help', back: 'Could you take a look at this?' });
  laptop.sync.run();
  assert.equal(desktop.sync.run()!.merged > 0, true);
  assert.equal(desktop.cards.list()[0].back, card.back);

  laptop.cards.edit(card.id, { note: 'old note' }); await later();
  desktop.cards.edit(card.id, { note: 'new note' });
  laptop.sync.run(); desktop.sync.run(); laptop.sync.run();
  assert.deepEqual([laptop, desktop].map(d => d.cards.list()[0].note), ['new note', 'new note']);

  await later(); laptop.cards.remove(card.id); laptop.sync.run(); desktop.sync.run();
  assert.equal(desktop.cards.list().length, 0, 'a deleted card stays deleted');
  assert.equal(desktop.sync.run()!.merged, 0, 'a file that did not change is not read again');
});

test('merging twice changes nothing', () => {
  const a = device(), b = device();
  a.cards.add({ front: 'x', back: 'One sentence to say.' });
  assert.ok(mergeAll(b.db, exportAll(a.db)) > 0);
  assert.equal(mergeAll(b.db, exportAll(a.db)), 0);
});

test('choices that belong to one computer do not travel', () => {
  const a = device(), b = device();
  a.db.settings.set({ agent: 'codex', syncDir: 'C:\\only-here', newPerDay: 5 });
  mergeAll(b.db, exportAll(a.db));
  const s = b.db.settings.get();
  assert.deepEqual([s.agent, s.syncDir, s.newPerDay], ['auto', '', 5]);
});

test('a new computer that joins the folder does not reset the choices made on the old one', async () => {
  const dir = join(home, 'joining'), old = device(), fresh = device();
  mkdirSync(dir);
  old.db.settings.set({ newPerDay: 5, retention: 0.85, syncDir: dir }); old.sync.run(); await later();
  fresh.db.settings.set({ agent: 'codex' }); fresh.db.settings.set({ syncDir: dir }); // both belong to this computer only
  assert.deepEqual(fresh.sync.run()!.devices, 1);
  old.sync.run();
  for (const d of [old, fresh]) assert.deepEqual([d.db.settings.get().newPerDay, d.db.settings.get().retention], [5, 0.85]);
  assert.equal(old.db.settings.get().agent, 'auto');
});

test('recordings stay on the device that made them, their text travels', async () => {
  const a = device(), b = device(), t = a.talks.add(talk);
  await a.talks.setAudio(t.id, 'audio/webm;codecs=opus', new Uint8Array([1, 2, 3]));
  assert.equal(a.talks.get(t.id)!.hasAudio, true);
  mergeAll(b.db, exportAll(a.db));
  assert.deepEqual([b.talks.get(t.id)!.hasAudio, b.talks.get(t.id)!.transcript], [false, 'hello']);
});

test('broken, foreign and newer files are refused or skipped', () => {
  const { db, cards, sync } = device(), dir = join(home, 'messy');
  assert.throws(() => mergeAll(db, { hello: 1 }), /not a Learn With Your Agent backup/);
  assert.throws(() => mergeAll(db, { format: 'learnwithyouragent', version: 2, tables: {} }), /newer version/);
  assert.equal(mergeAll(db, { format: 'lawyoa', version: 1, tables: {} }), 0, 'a backup made before the new name');
  assert.equal(mergeAll(db, { format: 'learnwithyouragent', version: 1, tables: { cards: [{ id: 5 }, { id: 'a', updated_at: 1 }, { id: 'b', updated_at: 1, front: 'x', 'back"; DROP TABLE cards; --': 1 }], users: [{ id: 'x', updated_at: 1 }] } }), 0);
  assert.deepEqual(cards.list(), []);
  mkdirSync(dir);
  writeFileSync(join(dir, 'learnwithyouragent-other.json'), '{"format":"learnwithyouragent","version":1,"tab');
  writeFileSync(join(dir, 'holiday.json'), '{}');
  db.settings.set({ syncDir: dir });
  assert.deepEqual(sync.run(), { merged: 0, devices: 1 });
  assert.match(sync.check('relative/path')!, /full path/);
  assert.match(sync.check(join(home, 'nowhere'))!, /does not exist/);
});

test('cards can always leave for Anki', () => {
  const { db, cards } = device();
  cards.add({ front: 'You compare <A> & B', hint: 'It ____', back: 'It depends on\tthe load.', note: 'Line 1\nLine 2' });
  const lines = exportForAnki(db).split('\n'), row = lines.at(-1)!.split('\t');
  assert.deepEqual(lines.slice(0, 2), ['#separator:tab', '#html:true']);
  assert.equal(row.length, 3);
  assert.equal(row[0], 'You compare &lt;A&gt; &amp; B<br><br>It ____');
  assert.ok(row[1].endsWith('Line 1<br>Line 2'));
});
