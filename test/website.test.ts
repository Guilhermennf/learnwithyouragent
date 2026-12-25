// What only the website does: it keeps its own data, and it talks to OpenRouter.
import { profile } from './home.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { exportAll, mergeAll } from '../src/core/backup.ts';
import { loadPacks } from '../src/server/packs.ts';
import { openFile } from '../src/server/sqlite.ts';
import { sampleBackup } from '../src/shared/sample.ts';
import type { AppState, Job, Talk } from '../src/shared/schema.ts';
import { localApp } from '../src/web/local/app.ts';
import { FREE_MODELS, keyFor, newTicket, openRouter } from '../src/web/local/openrouter.ts';
import { memoryStore, saver, type Store } from '../src/web/local/store.ts';

const packs = loadPacks(), HEAD = { 'content-type': 'application/json' };
const open = async (store: Store, more: Partial<Parameters<typeof localApp>[0]> = {}) => {
  const app = await localApp({ store, packs, ...more });
  const get = async <T>(path: string, json?: unknown, method = json ? 'POST' : 'GET') => { const r = await app.request(path, { method, headers: HEAD, body: json ? JSON.stringify(json) : undefined }); assert.ok(r.ok, `${path}: ${r.status}`); return r.json() as Promise<T>; };
  return { ...app, get };
};
const talk = { topicId: null, sessionId: null, mode: 'free', prompt: 'Hello', round: 1, seconds: 30, spoken: 20, pauses: 1, transcript: 'hello from the page' };

test('everything is still there after the page was closed', async () => {
  const store = memoryStore(), first = await open(store);
  await first.get('/api/profile', profile, 'PUT');
  const { id } = await first.get<Talk>('/api/talks', talk);
  await first.request(`/api/talks/${id}/audio`, { method: 'PUT', body: new Uint8Array([1, 2, 3]), headers: { 'content-type': 'audio/mp4' } });
  await first.flush();
  assert.deepEqual((await store.names()).sort(), ['data.db', `recordings/${id}.m4a`]);

  const again = await open(store), state = await again.get<AppState>('/api/state');
  assert.deepEqual([state.on, state.profile?.goal, state.sample], ['website', profile.goal, false]);
  const audio = await again.request(`/api/talks/${id}/audio`);
  assert.deepEqual([audio.headers.get('content-type'), [...new Uint8Array(await audio.arrayBuffer())]], ['audio/mp4', [1, 2, 3]]);
  await again.get(`/api/talks/${id}`, undefined, 'DELETE');
  assert.deepEqual(await store.names(), ['data.db'], 'removing a talk removes the recording');
});

test('an untouched page saves nothing, and a changed page saves by itself', async () => {
  const store = memoryStore(), app = await open(store);
  await app.get('/api/state'); await app.get('/api/topics');
  await sleep(500);
  assert.deepEqual(await store.names(), []);
  await app.get('/api/talks', talk);
  await sleep(600);
  assert.deepEqual(await store.names(), ['data.db']);
});

test('a full browser is reported, and the next chance to save is used', async () => {
  const real = memoryStore(), problems: (string | null)[] = [];
  let full = true;
  const app = await open({ ...real, set: async (n, b) => { if (full) throw new Error('QuotaExceededError'); await real.set(n, b); } }, { onProblem: p => problems.push(p && p.message) });
  await app.get('/api/talks', talk); await app.flush();
  full = false;
  await app.flush();
  assert.deepEqual(problems, ['QuotaExceededError', null]);
  assert.deepEqual(await real.names(), ['data.db']);
});

test('saving never runs twice at the same time, and the last change wins', async () => {
  let at = 0, most = 0, value = 0, saved = -1;
  const s = saver(async () => { most = Math.max(most, ++at); const v = value; await sleep(20); saved = v; at--; }, () => {}, 5);
  for (value = 1; value < 12; value++) { s.soon(); await sleep(7); }
  value = 99; s.soon();
  await s.flush();
  assert.deepEqual([most, saved], [1, 99]);
});

test('a backup moves between the website and a computer in both directions', async () => {
  const site = await open(memoryStore()), computer = openFile(':memory:');
  await site.get('/api/talks', talk);
  assert.ok(mergeAll(computer, await site.get('/api/export/backup')) > 0);
  assert.equal(computer.get<{ transcript: string }>('SELECT transcript FROM talks')!.transcript, 'hello from the page');
  mergeAll(computer, sampleBackup());
  assert.ok((await site.get<{ changed: number }>('/api/import/backup', exportAll(computer))).changed > 40);
  assert.equal((await site.get<Talk[]>('/api/talks')).length, 12);
});

test('the reminder to save a backup comes after a week with talks, and goes away', async () => {
  const site = await open(memoryStore()), due = async () => (await site.get<AppState>('/api/state')).backupDue;
  await site.get('/api/talks', talk);
  assert.equal(await due(), false, 'not on the first day');
  site.db.run('UPDATE talks SET created_at = ?', Date.now() - 8 * 86_400_000);
  assert.equal(await due(), true);
  await site.get('/api/export/backup');
  assert.equal(await due(), false);
  assert.equal((await (await open(memoryStore(), { sample: true })).get<AppState>('/api/state')).sample, true);
});

test('recorded lines of the pack play from their files, and nothing is asked from a server', async () => {
  const line = packs[0].topics[0].lesson!.scenes[0].say, { voiceKey } = await import('../src/shared/hash.ts'), url = '/packs/x/audio/y.mp3';
  const site = await open(memoryStore(), { audio: Promise.resolve(new Map([[await voiceKey(line, packs[0].voice), { url, marks: [] }]])) });
  assert.deepEqual(await site.get('/api/voice/speak', { text: line }), { url, marks: [] });
  assert.deepEqual(await site.get('/api/voice/speak', { text: 'Something new.' }), { url: null, marks: [] }, 'the browser reads this one');
  assert.equal((await site.request('/api/topics/rag/video', { method: 'POST' })).status, 404, 'videos are for the computer');
  assert.equal((await site.request('/api/settings', { method: 'PUT', headers: HEAD, body: '{"syncDir":"C:/x"}' })).status, 400);
});

/* ---------- OpenRouter ---------- */

test('signing in to OpenRouter uses a code that is worthless without our secret', async () => {
  const one = await newTicket('https://example.org/'), two = await newTicket('https://example.org/'), q = new URL(one.url);
  assert.equal(q.origin + q.pathname, 'https://openrouter.ai/auth');
  assert.equal(q.searchParams.get('code_challenge'), createHash('sha256').update(one.verifier).digest('base64url'));
  assert.deepEqual(['callback_url', 'code_challenge_method', 'state', 'limit', 'expiration'].map(k => q.searchParams.get(k)), ['https://example.org/', 'S256', one.state, '1', '1-day']);
  assert.ok(!one.url.includes(one.verifier), 'the secret never leaves the page before the exchange');
  assert.ok(one.verifier.length >= 43 && one.verifier !== two.verifier && one.state !== two.state);

  const sent: unknown[] = [];
  const key = await keyFor('abc', one.verifier, async (url, init) => { sent.push(String(url), JSON.parse(String(init!.body))); return Response.json({ key: 'sk-or-test' }); });
  assert.equal(key, 'sk-or-test');
  assert.deepEqual(sent, ['https://openrouter.ai/api/v1/auth/keys', { code: 'abc', code_verifier: one.verifier, code_challenge_method: 'S256' }]);
  await assert.rejects(() => keyFor('old', one.verifier, async () => Response.json({ error: 'expired' }, { status: 400 })), /did not accept/);
});

const request = { system: 'You are a coach.', prompt: 'Correct this.', schema: { type: 'object' }, model: '', quick: true, signal: new AbortController().signal };

test('a request to OpenRouter asks for our exact shape, from free models first', async () => {
  let init: RequestInit | undefined;
  const r = openRouter(async (_, i) => { init = i; return Response.json({ model: 'some/free-model', usage: { prompt_tokens: 12, completion_tokens: 3 }, choices: [{ message: { content: '{"ok":true}' } }] }); });
  assert.equal((await r.adapter.status()).state, 'signed-out');
  await assert.rejects(() => r.adapter.ask(request), (e: any) => e.signIn === 'openrouter', 'offers to connect');
  r.connect('sk-or-test');
  assert.equal((await r.adapter.status()).state, 'ready');
  assert.deepEqual(await r.adapter.ask(request), { answer: '{"ok":true}', model: 'some/free-model', tokens: { in: 12, out: 3 } });
  const body = JSON.parse(String(init!.body));
  assert.deepEqual([body.models, body.model, body.provider, body.response_format.json_schema.strict], [FREE_MODELS, undefined, { require_parameters: true }, true]);
  assert.equal((init!.headers as Record<string, string>).authorization, 'Bearer sk-or-test');
  await r.adapter.ask({ ...request, model: 'some/model' });
  assert.deepEqual([JSON.parse(String(init!.body)).model, JSON.parse(String(init!.body)).models], ['some/model', undefined]);
});

test('what goes wrong at OpenRouter is explained, and a dead key is forgotten', async () => {
  const answers: Response[] = [], r = openRouter(async () => answers.shift()!), fails = async (res: Response, text: RegExp) => { answers.push(res); await assert.rejects(() => r.adapter.ask(request), text); };
  r.connect('sk-or-test');
  await fails(Response.json({ error: { message: 'slow down' } }, { status: 429 }), /50 free requests/);
  await fails(Response.json({ error: { message: 'No endpoints found' } }, { status: 404 }), /No free model/);
  await fails(Response.json({ error: { code: 502, message: 'Provider returned error' } }), /Provider returned error/);
  assert.equal((await r.adapter.status()).state, 'ready');
  await fails(Response.json({ error: { message: 'No auth' } }, { status: 401 }), /does not know this connection/);
  assert.equal((await r.adapter.status()).state, 'signed-out');
  const offline = openRouter(async () => { throw new TypeError('Failed to fetch'); });
  offline.connect('x');
  await assert.rejects(() => offline.adapter.ask(request), /did not answer/);
});

test('the key is never written down, not even next to the learner data', async t => {
  const written: string[] = [], storage = { getItem: () => null, setItem: (...what: string[]) => { written.push(what.join()); }, removeItem: () => {} };
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    const was = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value: storage, configurable: true });
    t.after(() => { if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });
  }
  const store = memoryStore(), app = await open(store, { signIn: async () => 'sk-or-secret-key' });
  await app.get('/api/profile', profile, 'PUT');
  await app.get('/api/settings', { agent: 'openrouter' }, 'PUT');
  const { id } = await app.get<Job>('/api/agents/openrouter/sign-in', {});
  for (let i = 0; i < 50 && (await app.get<Job>(`/api/jobs/${id}`)).status !== 'done'; i++) await sleep(5);
  assert.deepEqual((await app.get<AppState>('/api/state')).agent, { id: 'openrouter', label: 'OpenRouter', state: 'ready', detail: 'Connected until you close this page.' });
  await app.flush();
  for (const name of await store.names()) assert.ok(!Buffer.from((await store.get(name))!).includes('sk-or-secret-key'), name);
  assert.ok(!JSON.stringify(await app.get('/api/export/backup')).includes('sk-or-secret-key'), 'nor in a backup');
  assert.ok(!JSON.stringify(await app.get(`/api/jobs/${id}`)).includes('sk-or-secret-key'), 'nor in the answer to the screen');
  const again = await open(memoryStore());
  await again.connect('sk-or-secret-key');
  assert.equal((await again.get<AppState>('/api/state')).agent!.state, 'ready', 'also when the page itself went to OpenRouter and came back');
  await app.get('/api/agents/openrouter/sign-out', {});
  assert.equal((await app.get<AppState>('/api/state')).agent!.state, 'signed-out');
  assert.deepEqual(written, [], 'nor in the storage of the browser');
});

test('the parts that the website shares with the computer use nothing from Node.js', () => {
  const src = new URL('../src/', import.meta.url), files = ['core', 'shared', 'web'].flatMap(part => readdirSync(new URL(part, src), { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f)).map(f => `${part}/${f.replaceAll('\\', '/')}`));
  assert.ok(files.length > 50);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, src), 'utf8'), /(from|import)\s*\(?['"](node:|(\.\.\/)+server\/)/, f);
});
