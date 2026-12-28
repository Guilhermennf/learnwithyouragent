import { home, lesson, profile, standIn } from './home.ts';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { topicStore } from '../src/core/topics.ts';
import { openFile } from '../src/server/sqlite.ts';
import { createApp } from '../src/server/http.ts';
import { desktopIcon } from '../src/server/icon.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { loadPacks } from '../src/server/packs.ts';
import type { Job, Talk } from '../src/shared/schema.ts';

ensureFolders();
type Call = { method?: string; json?: unknown; host?: string; ip?: string; headers?: Record<string, string>; body?: BodyInit };
function client(options: Partial<Parameters<typeof createApp>[0]> = {}) {
  const made = createApp({ db: openFile(':memory:'), packs: loadPacks(), openWindow: () => { throw new Error('No window in a test.'); }, ...options });
  const call = (path: string, o: Call = {}) => made.app.request(`http://localhost${path}`, {
    method: o.method ?? (o.json || o.body ? 'POST' : 'GET'), body: o.json ? JSON.stringify(o.json) : o.body, headers: { host: o.host ?? 'localhost:4747', 'x-app': '1', ...o.headers },
  }, { incoming: { socket: { remoteAddress: o.ip ?? '127.0.0.1' } } });
  const get = async <T>(path: string, o?: Call): Promise<T> => { const r = await call(path, o); assert.ok(r.ok, `${path}: ${r.status} ${await r.clone().text()}`); return r.json() as Promise<T>; };
  return { ...made, call, get };
}
test('other websites can neither read nor change anything', async () => {
  const { call } = client();
  assert.equal((await call('/api/state', { host: 'evil.example' })).status, 403, 'DNS rebinding');
  assert.equal((await call('/api/settings', { method: 'PUT', body: '{"model":"x"}', headers: { 'x-app': '' } })).status, 403, 'a form on another site');
  const res = await call('/api/state');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.match(res.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('files outside the web app are never served', async () => {
  const { call } = client();
  for (const path of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/..%5c..%5cpackage.json']) assert.ok(!(await (await call(path)).text()).includes('"dependencies"'), path);
  assert.equal((await call('/api/voice/audio/..%2f..%2fdata')).status, 404);
});

test('one button puts the icon on the desktop, but only on this computer and only for the usual app', async () => {
  const other = client(), desktop = join(home, 'a desktop'), db = openFile(':memory:');
  mkdirSync(desktop);
  assert.equal((await other.get<{ icon: null }>('/api/setup')).icon, null, 'an app on another port');
  assert.equal((await other.call('/api/icon', { method: 'POST' })).status, 404);

  const { call, get, phoneCode } = client({ db, icon: desktopIcon(db, { desktop }), lan: true, hosts: ['192.168.0.5'] }), phone = { ip: '192.168.0.20', host: '192.168.0.5:4747' };
  assert.equal((await get<{ icon: boolean }>('/api/setup')).icon, false);
  const cookie = (await call('/api/pair', { ...phone, json: { code: phoneCode() } })).headers.get('set-cookie')!.split(';')[0];
  assert.equal((await call('/api/icon', { ...phone, method: 'POST', headers: { cookie } })).status, 403);
  assert.equal(readdirSync(desktop).length, 0);
  assert.equal((await call('/api/icon', { method: 'POST' })).status, 200);
  assert.deepEqual([(await get<{ icon: boolean }>('/api/setup')).icon, readdirSync(desktop).length], [true, 1]);
});

test('a phone needs --lan and the code from the terminal', async () => {
  const phone = { ip: '192.168.0.20', host: '192.168.0.5:4747' }, closed = client();
  assert.equal((await closed.call('/api/state', phone)).status, 403);

  const { call, phoneCode } = client({ lan: true, hosts: ['192.168.0.5'] });
  assert.equal((await call('/api/state', phone)).status, 401);
  assert.equal((await call('/api/state', { ...phone, host: 'evil.example' })).status, 403);
  assert.equal((await call('/api/pair', { ...phone, json: { code: '000000x' } })).status, phoneCode() === '000000' ? 200 : 401);
  const paired = await call('/api/pair', { ...phone, json: { code: `${phoneCode().slice(0, 3)} ${phoneCode().slice(3)}` } }), cookie = paired.headers.get('set-cookie')!;
  assert.equal(paired.status, 200);
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await call('/api/state', { ...phone, headers: { cookie: cookie.split(';')[0] } })).status, 200);
  assert.equal((await call('/api/state', { ...phone, headers: { cookie: 'phone=abc' } })).status, 401);
});

test('only the person in front of the computer can open a sign-in window', async () => {
  const phone = { ip: '192.168.0.20', host: '192.168.0.5:4747' }, { call, phoneCode } = client({ lan: true, hosts: ['192.168.0.5'] });
  const cookie = (await call('/api/pair', { ...phone, json: { code: phoneCode() } })).headers.get('set-cookie')!.split(';')[0], joined = { ...phone, headers: { cookie } };
  assert.equal((await call('/api/agents/claude/sign-in', { ...joined, method: 'POST' })).status, 403);
  assert.equal((await (await call('/api/setup', joined)).json() as { here: boolean }).here, false, 'so the phone does not show the button');
  assert.equal((await call('/api/agents/claude/sign-in', { method: 'POST', headers: { 'x-app': '' } })).status, 403, 'another website');
  assert.equal((await (await call('/api/setup')).json() as { here: boolean }).here, true);
  for (const id of ['codex', 'manual', 'calc.exe']) assert.equal((await call(`/api/agents/${id}/sign-in`, { method: 'POST' })).status, 404, `${id} is not an installed agent`);
});

test('a second click on "Sign in" does not open a second window', async () => {
  const claude = standIn('claude', 'console.log(JSON.stringify({ loggedIn: false }));'), waiting = new Set<string>();
  let windows = 0;
  const { get } = client({ openWindow: async () => { windows++; return { closed: new Promise<void>(() => {}) }; } });
  const click = async () => { const { id } = await get<Job>('/api/agents/claude/sign-in', { method: 'POST' }); waiting.add(id); return id; }, cancel = (id: string) => get(`/api/jobs/${id}`, { method: 'DELETE' });
  try {
    const first = await click();
    for (let i = 0; i < 200 && !windows; i++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual([await click(), windows], [first, 1]);
    await cancel(first);
    assert.notEqual(await click(), first, 'after "Cancel" it may');
  } finally {
    for (const id of waiting) await cancel(id); // a job that waits for its window would keep this test alive
    claude.remove();
  }
});

test('a visitor behind a proxy on this computer still needs the code', async () => {
  const { call } = client({ lan: true, hosts: ['my-pc.tail1234.ts.net'] }), forwarded = { 'x-forwarded-for': '100.64.0.9' };
  assert.equal((await call('/api/state', { host: 'my-pc.tail1234.ts.net', headers: forwarded })).status, 401);
  assert.equal((await call('/api/state', { host: 'localhost:4747', headers: forwarded })).status, 401, 'pretending to be localhost');
  assert.equal((await client().call('/api/state', { headers: forwarded })).status, 403, 'a proxy nobody asked for');
});

test('guessing the phone code gets a new code and a five minute break', async () => {
  const { call, phoneCode } = client({ lan: true, hosts: ['192.168.0.5'] }), phone = { ip: '192.168.0.20', host: '192.168.0.5' }, first = phoneCode();
  const wrong = first === '111111' ? '222222' : '111111', log = console.log;
  console.log = () => {};
  for (let i = 0; i < 8; i++) assert.equal((await call('/api/pair', { ...phone, json: { code: wrong } })).status, 401);
  console.log = log;
  assert.equal((await call('/api/pair', { ...phone, json: { code: phoneCode() } })).status, 429);
});

test('no MP4 is promised for a language the natural voice cannot speak', async () => {
  const db = openFile(':memory:'), { call, get } = client({ db }), topics = topicStore(db, []);
  await get('/api/profile', { method: 'PUT', json: { ...profile, target: { code: 'es-MX', name: 'Spanish' } } });
  assert.ok((await get<{ lesson: unknown }[]>('/api/topics')).every(t => !t.lesson), 'the English lessons are not for them');
  const topic = topics.saveLesson(topics.create({ title: 'En el hotel', source: 'you' }).id, lesson, 'claude')!, res = await call(`/api/topics/${topic.id}/video`, { method: 'POST' });
  assert.equal(res.status, 409);
  assert.match((await res.json() as { error: string }).error, /only speaks English/);
});

test('every style has its own video file', async () => {
  const { call } = client();
  mkdirSync(join(home, 'videos'), { recursive: true });
  writeFileSync(join(home, 'videos', 'rag.mp4'), 'text'); writeFileSync(join(home, 'videos', 'rag.cartoon.mp4'), 'cartoon');
  const video = async (look: string) => { const res = await call(`/api/topics/rag/video?look=${look}`); return res.status === 200 ? await res.text() : res.status; };
  assert.deepEqual([await video('text'), await video('cartoon'), await video('3d'), await video('../../x')], ['text', 'cartoon', 404, 'text']);
});

test('a player can ask for a part of a recording, which Safari needs', async () => {
  const { call, get } = client(), talk = await get<Talk>('/api/talks', { json: { topicId: null, sessionId: null, mode: 'free', prompt: '', round: 1, seconds: 10, spoken: 8, pauses: 0, transcript: '' } });
  await get(`/api/talks/${talk.id}/audio`, { method: 'PUT', body: new Uint8Array(1000).fill(7), headers: { 'content-type': 'audio/webm' } });
  const part = await call(`/api/talks/${talk.id}/audio`, { headers: { range: 'bytes=10-19' } });
  assert.deepEqual([part.status, part.headers.get('content-range'), (await part.arrayBuffer()).byteLength], [206, 'bytes 10-19/1000', 10]);
  assert.equal((await call(`/api/talks/${talk.id}/audio`, { headers: { range: 'bytes=5000-' } })).status, 416);
});

test('a recording name cannot leave its folder', async () => {
  const { call } = client();
  writeFileSync(join(home, 'secret.webm'), 'secret');
  assert.equal((await call('/api/talks/..%2fsecret/audio')).status, 404);
  assert.equal((await call('/api/talks/..%2fsecret/audio', { method: 'PUT', body: 'x', headers: { 'content-type': 'audio/webm' } })).status, 404);
});
