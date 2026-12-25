import { home } from './home.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { importCards, plain } from '../src/core/anki.ts';
import { readPackage, readProfile } from '../src/server/anki-files.ts';
import { readAnki } from '../src/web/local/anki.ts';
import { cardStore } from '../src/core/cards.ts';
import { openFile } from '../src/server/sqlite.ts';

const CRT = 1_700_000_000, DAY = 86_400_000;
const bytes = (field: number, text: string) => { const b = Buffer.from(text); return Buffer.concat([Buffer.from([field * 8 + 2, b.length]), b]); };

/** A small collection with one normal card, one cloze note with two cards, and one empty card. */
function collection(name: string, modern: boolean) {
  const file = join(home, name), db = new DatabaseSync(file);
  db.exec(`CREATE TABLE col (id INTEGER, crt INTEGER, models TEXT, decks TEXT);
    CREATE TABLE notes (id INTEGER, guid TEXT, mid INTEGER, flds TEXT);
    CREATE TABLE cards (id INTEGER, nid INTEGER, did INTEGER, ord INTEGER, type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER, reps INTEGER, lapses INTEGER, odue INTEGER, odid INTEGER, data TEXT);
    CREATE TABLE revlog (id INTEGER, cid INTEGER, ease INTEGER, time INTEGER, type INTEGER);`);
  const basic: [string, string] = ['{{Front}}', '{{FrontSide}}<hr id=answer>{{Back}}{{#Extra}}<br>{{Extra}}{{/Extra}}'], cloze: [string, string] = ['{{cloze:Text}}', '{{cloze:Text}}'];
  if (modern) {
    db.exec(`INSERT INTO col VALUES (1, ${CRT}, '', ''); CREATE TABLE notetypes (id INTEGER); CREATE TABLE decks (id INTEGER, name TEXT);
      CREATE TABLE fields (ntid INTEGER, ord INTEGER, name TEXT); CREATE TABLE templates (ntid INTEGER, ord INTEGER, config BLOB);
      INSERT INTO notetypes VALUES (10), (11); INSERT INTO fields VALUES (10,0,'Front'),(10,1,'Back'),(10,2,'Extra'),(11,0,'Text');`);
    db.prepare('INSERT INTO decks VALUES (1, ?)').run('English\x1fWork');
    const add = db.prepare('INSERT INTO templates VALUES (?, 0, ?)');
    add.run(10, Buffer.concat([bytes(1, basic[0]), bytes(2, basic[1])])); add.run(11, Buffer.concat([bytes(1, cloze[0]), bytes(2, cloze[1])]));
  } else {
    const model = (id: number, flds: string[], [qfmt, afmt]: [string, string]) => ({ id, flds: flds.map(name => ({ name })), tmpls: [{ qfmt, afmt }] });
    db.prepare('INSERT INTO col VALUES (1, ?, ?, ?)').run(CRT, JSON.stringify({ 10: model(10, ['Front', 'Back', 'Extra'], basic), 11: model(11, ['Text'], cloze) }), JSON.stringify({ 1: { id: 1, name: 'English::Work' } }));
  }
  const note = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?)');
  note.run(100, 'guid-a', 10, 'You say <b>hello</b>&nbsp;[sound:x.mp3]\x1fNice to meet you.<script>alert(1)</script>\x1fUse it once');
  note.run(101, 'guid-b', 11, 'We {{c1::ship::verb}} on {{c2::Friday}}.');
  note.run(102, 'guid-c', 10, '\x1f\x1f');
  const card = db.prepare('INSERT INTO cards VALUES (?,?,1,?,?,?,?,?,?,?,0,0,?)');
  card.run(1000, 100, 0, 2, 2, 400, 30, 9, 2, '{"s":41.5,"d":6.2}');
  card.run(1001, 101, 0, 0, 0, 1, 0, 0, 0, '');
  card.run(1002, 101, 1, 2, -1, 10, 12, 3, 0, 'not json');
  card.run(1003, 102, 0, 0, 0, 2, 0, 0, 0, '');
  const log = db.prepare('INSERT INTO revlog VALUES (?,?,?,?,?)');
  log.run(CRT * 1000 + DAY, 1000, 3, 5000, 0); log.run(CRT * 1000 + 5 * DAY, 1000, 4, 3000, 1); log.run(CRT * 1000 + 6 * DAY, 1000, 0, 0, 4);
  db.close();
  return file;
}

for (const modern of [true, false]) test(`reads ${modern ? 'current' : 'older'} Anki collections`, async () => {
  const file = collection(`read-${modern}.anki2`, modern), before = readFileSync(file), p = await readProfile(file), [a, b, c] = p.cards;
  assert.deepEqual([p.cards.length, p.empty, p.reviews, p.media], [3, 1, 2, 1]);
  assert.deepEqual(p.decks, [{ name: 'English::Work', cards: 3 }]);
  assert.deepEqual([a.front, a.back, a.note], ['You say hello', 'Nice to meet you.', 'Use it once']);
  assert.deepEqual([a.stability, a.difficulty, a.lapses, a.due], [41.5, 6.2, 2, CRT * 1000 + 400 * DAY]);
  assert.deepEqual([b.front, b.back, b.state], ['We [verb] on Friday.', 'We ship on Friday.', 0]);
  assert.deepEqual([c.front, c.suspended, c.stability], ['We ship on [...].', true, 12]);
  assert.deepEqual(readFileSync(file), before, 'the original file is never written to');
});

for (const [place, open] of [['a computer', readPackage], ['the website', readAnki]] as const) test(`${place} opens .apkg and .colpkg files, new and old`, async () => {
  const modern = readFileSync(collection(`${place} new.anki2`, true)), old = readFileSync(collection(`${place} old.anki2`, false));
  const placeholder = Buffer.from('Please update Anki');
  assert.equal((await open(zipSync({ 'collection.anki21b': zstdCompressSync(modern), 'collection.anki2': placeholder, media: placeholder }))).cards.length, 3);
  assert.equal((await open(zipSync({ 'collection.anki21': old, 'collection.anki2': placeholder }))).cards.length, 3);
  await assert.rejects(() => open(zipSync({ 'notes.txt': placeholder })), /No Anki collection/);
});

test('importing keeps the history, and importing again adds nothing', async () => {
  const db = openFile(':memory:'), { cards } = await readProfile(collection('import.anki2', true));
  assert.deepEqual(importCards(db, cards, true), { added: 3, updated: 0, unchanged: 0 });
  assert.deepEqual(importCards(db, cards, true), { added: 0, updated: 0, unchanged: 3 });
  const mine = cardStore(db).list().find(c => c.back === 'Nice to meet you.')!;
  assert.deepEqual([mine.state, mine.stability, mine.reps], [2, 41.5, 9]);
  assert.equal(db.get<{ n: number }>('SELECT count(*) n FROM reviews')!.n, 2);

  cardStore(db).review(mine.id, 3); // newer work in the app is not overwritten by the older Anki file
  assert.equal(importCards(db, cards, true).updated, 0);
  const later = cards.map(c => ({ ...c, lastReview: Date.now() + DAY, stability: 99 }));
  assert.equal(importCards(db, later, true).updated, 3);
});

test('importing without the schedule starts from zero', async () => {
  const db = openFile(':memory:');
  importCards(db, (await readProfile(collection('fresh.anki2', true))).cards, false);
  assert.ok(cardStore(db).list().every(c => c.state === 0 && c.reps === 0));
});

test('card text can never run anything', () => {
  assert.equal(plain('<img src=x onerror=alert(1)>Hi<br>there &lt;b&gt; &#8594; &#x2192; &amp;amp;'), 'Hi\nthere <b> → → &amp;');
  assert.equal(plain('<style>.card{color:red}</style><div>A</div><div>B</div>'), 'A\nB');
});
