import { home, standIn } from './home.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { createApp } from '../src/server/http.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile, sqliteFile } from '../src/server/sqlite.ts';
import { newer, updates } from '../src/server/update.ts';
import type { UpdateStatus } from '../src/shared/schema.ts';
import { REPOSITORY, ZIPS } from '../src/shared/text.ts';

// The whole way with a real download is in e2e/update.test.ts. Here are the parts, and everything that can go wrong.
ensureFolders();
const file = `learnwithyouragent-${ZIPS[`${process.platform}-${process.arch}`] ?? 'linux'}.zip`, sha = (data: Uint8Array) => `sha256:${createHash('sha256').update(data).digest('hex')}`;
const said = (version: string, zip = new Uint8Array(), digest: string | null = sha(zip)) => ({ tag_name: `v${version}`, html_url: `${REPOSITORY}/releases/tag/v${version}`, assets: [{ name: file, size: zip.length, digest, browser_download_url: `${REPOSITORY}/releases/download/v${version}/${file}` }] });
const broken = zipSync({ 'start.cmd': Buffer.from('x'), 'start.command': Buffer.from('x'), 'app/package.json': Buffer.from('{"version":"0.6.0"}'), 'app/scripts/start.js': Buffer.from(''), 'app/node/node': Buffer.from('not a program'), 'app/node/node.exe': Buffer.from('not a program'), '../../outside.txt': Buffer.from('x') });

/** An unpacked download, a copy of the code or a package from npx, with a stand-in for GitHub. */
function made(kind: 'download' | 'code' | 'package', answer: () => unknown, zip: Uint8Array = broken, window = true) {
  const root = mkdtempSync(join(home, 'app ')), folder = join(root, 'versions'), asked: string[] = [], db = openFile(join(root, 'data.db'));
  if (kind !== 'package') mkdirSync(join(root, kind === 'code' ? 'src' : 'node'));
  let again = 0;
  const update = updates({ db, version: '0.5.0', root, folder, again: window ? () => { again++; } : undefined, send: async url => {
    asked.push(String(url));
    if (!String(url).startsWith('https://api.github.com/')) return new Response(zip as BodyInit);
    const body = answer();
    return body ? Response.json(body) : new Response('', { status: 403 });
  } });
  const press = async (busy = () => false) => { await update.start(busy); return update.status(); };
  return { ...update, press, asked, db, root, folder, again: () => again, files: () => (existsSync(folder) ? readdirSync(folder).toSorted() : []) };
}

test('numbers of versions are compared as numbers', () => {
  assert.deepEqual([newer('0.10.0', '0.9.0'), newer('0.9.0', '0.10.0'), newer('1.0.0', '0.99.99'), newer('0.5.0', '0.5.0')], [true, false, true, false]);
});

test('the app asks GitHub once a day, and says nothing about the learner', async () => {
  const app = made('download', () => said('0.6.0', broken));
  assert.deepEqual([app.status().next, app.status().asked], [null, null], 'it starts without an answer');
  await Promise.all([app.check(), app.check()]);
  await app.check();
  assert.deepEqual(app.asked, ['https://api.github.com/repos/Guilhermennf/learnwithyouragent/releases/latest'], 'one question');
  assert.deepEqual(app.status().next, { version: '0.6.0', page: `${REPOSITORY}/releases/tag/v0.6.0`, button: true, command: undefined });
  app.db.local.set('update', { ...app.db.local.get<object>('update'), asked: Date.now() - 25 * 3_600_000 });
  await app.check();
  assert.equal(app.asked.length, 2, 'the next day');
  app.daily(false);
  app.db.local.set('update', { ...app.db.local.get<object>('update'), asked: 0 });
  await app.check();
  assert.equal(app.asked.length, 2, 'never by itself when the person does not want it');
  await app.check(true);
  assert.deepEqual([app.asked.length, app.status().daily], [3, false], 'but the button still works');
});

test('an older or equal version is no news, and strange answers are none either', async () => {
  for (const version of ['0.5.0', '0.4.9']) { const app = made('download', () => said(version)); await app.check(); assert.equal(app.status().next, null, version); }
  for (const answer of [null, { tag_name: 'nightly' }, { ...said('0.6.0'), html_url: 'https://evil.example/' }]) {
    const app = made('download', () => answer);
    await app.check(); // quiet, because nobody asked for it
    await app.check();
    assert.deepEqual([app.status().next, app.asked.length], [null, 1], 'and it leaves GitHub alone for a while');
    await assert.rejects(app.check(true), /GitHub/, 'only somebody who pressed the button hears about it');
  }
  const elsewhere = said('0.6.0'), app = made('download', () => ({ ...elsewhere, assets: [{ ...elsewhere.assets[0], browser_download_url: 'https://evil.example/app.zip' }] }));
  await app.check();
  assert.equal(app.status().next?.button, false, 'a file from another place is never used');
});

test('only an app in its own window has the button. Everybody else learns what to do', async () => {
  const git = standIn('git', ''), code = made('code', () => said('0.6.0'));
  await code.check();
  assert.deepEqual([code.status().next?.button, code.status().next?.command], [false, undefined], 'code from a ZIP: only the page of the new version');
  mkdirSync(join(code.root, '.git'));
  assert.deepEqual([code.status().next?.button, code.status().next?.command], [true, 'git pull']);
  git.remove();
  assert.equal(code.status().next?.button, false, 'without git');
  const npx = made('package', () => said('0.6.0')), closed = made('download', () => said('0.6.0'), broken, false);
  await npx.check(); await closed.check();
  assert.deepEqual([npx.status().next?.button, npx.status().next?.command], [false, `npx --yes ${REPOSITORY}/releases/download/v0.6.0/learnwithyouragent-0.6.0.tgz`]);
  assert.equal(closed.status().next?.button, false, 'nothing could start it again');
  assert.ok(readFileSync('README.md', 'utf8').includes(`npx --yes ${REPOSITORY}/releases/download/v`), 'the same command as in the README');
});

test('a damaged file is thrown away, and nothing changes', async () => {
  const app = made('download', () => said('0.6.0', broken, `sha256:${'0'.repeat(64)}`));
  await app.check();
  const { problem, going, next } = await app.press();
  assert.match(problem!.message, /not the file that GitHub promised/);
  assert.deepEqual([going, next?.version, app.again(), app.files()], [undefined, '0.6.0', 0, []]);
});

test('a version that does not run here never replaces the one that does', async t => {
  t.mock.method(console, 'error', () => {});
  const app = made('download', () => said('0.6.0', broken));
  app.db.settings.set({ newPerDay: 17 });
  await app.check();
  const { problem } = await app.press();
  assert.match(problem!.message, /does not run on this computer/);
  assert.match(problem!.hint, /your data did not change/);
  assert.deepEqual([app.again(), app.files()], [0, ['data-of-0.5.0.db']], 'the copy of the data stays, the version goes, and nothing says that it is the newest');
  assert.ok(!existsSync(join(app.root, 'outside.txt')) && !existsSync(join(app.root, '..', 'outside.txt')), 'a ZIP cannot write anywhere else');
  assert.equal(openFile(join(app.folder, 'data-of-0.5.0.db')).settings.get().newPerDay, 17);
});

test('a copy of the code gets exactly the new version, when git allows it', async () => {
  const log = join(home, 'git.log'), git = standIn('git', `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + '\\n'); if (process.env.GIT_FAILS && process.argv[2] === 'merge') { console.error('fatal: Not possible to fast-forward, aborting.'); process.exit(128); }`);
  const app = made('code', () => said('0.6.0'));
  mkdirSync(join(app.root, '.git'));
  await app.check();
  process.env.GIT_FAILS = '1';
  assert.deepEqual((await app.press()).problem, { message: 'Git could not update this folder.', hint: 'fatal: Not possible to fast-forward, aborting.' });
  assert.equal(app.again(), 0);
  delete process.env.GIT_FAILS;
  let left = 1;
  assert.equal((await app.press(() => left-- > 0)).problem, undefined);
  git.remove();
  assert.equal(app.again(), 1, 'the window starts it again, after the AI is done');
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').slice(-2), [`fetch --no-tags ${REPOSITORY}.git refs/tags/v0.6.0`, 'merge --ff-only FETCH_HEAD']);
});

test('old versions go when a newer one runs', () => {
  const app = made('download', () => null);
  app.tidy(); // there was no update yet
  for (const name of ['0.3.0', '0.4.0', '0.5.0', '0.6.0', '0.2.0.old']) mkdirSync(join(app.folder, name), { recursive: true });
  for (const [name, text] of [['newest.txt', '0.4.0'], ['start.cmd', ''], ['data-of-0.4.0.db', '']]) writeFileSync(join(app.folder, name), text);
  app.tidy();
  assert.deepEqual(app.files(), ['0.4.0', '0.5.0', '0.6.0', 'data-of-0.4.0.db', 'newest.txt', 'start.cmd'], 'the one that the start file opens stays, and so does a newer one');
});

test('only the person at the computer can update, and a page on another device cannot', async () => {
  const db = openFile(':memory:'), update = updates({ db, version: '0.5.0', send: async () => Response.json(said('0.6.0')) }), { app, phoneCode } = createApp({ db, packs: [], update, lan: true, hosts: ['192.168.0.5'] });
  const call = (path: string, method = 'GET', host = 'localhost', ip = '127.0.0.1', headers: Record<string, string> = {}, json?: unknown) => app.request(`http://localhost/api${path}`, { method, headers: { host, 'x-app': '1', ...headers }, body: json ? JSON.stringify(json) : undefined }, { incoming: { socket: { remoteAddress: ip } } });
  const phone = ['192.168.0.5:4747', '192.168.0.20'] as const, cookie = (await call('/pair', 'POST', ...phone, {}, { code: phoneCode() })).headers.get('set-cookie')!.split(';')[0];
  assert.equal((await call('/update', 'GET')).status, 200);
  assert.equal((await (await call('/update', 'PUT', undefined, undefined, {}, { daily: false })).json() as UpdateStatus).daily, false);
  for (const [path, method] of [['/update', 'GET'], ['/update', 'POST'], ['/update', 'PUT'], ['/update/check', 'POST']]) assert.equal((await call(path, method, ...phone, { cookie })).status, 403, `${method} ${path}`);
  const without = createApp({ db, packs: [] }).app;
  assert.equal((await without.request('http://localhost/api/update', { headers: { host: 'localhost' } }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } })).status, 404);
});

test('a database can be copied while the app writes to it', () => {
  const from = sqliteFile(join(home, 'busy.db')), to = join(home, "it's a copy.db");
  from.exec('CREATE TABLE x (a); INSERT INTO x VALUES (1)');
  from.run('VACUUM INTO ?', [to]);
  assert.equal(sqliteFile(to).all('SELECT a FROM x', []).length, 1);
});
