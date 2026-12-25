import { home, lesson, profile } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openFile } from '../src/server/sqlite.ts';
import { createApp } from '../src/server/http.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { loadPacks } from '../src/server/packs.ts';
import type { AppState, Job, Session, Talk } from '../src/shared/schema.ts';

ensureFolders();
type Call = { method?: string; json?: unknown; host?: string; ip?: string; headers?: Record<string, string>; body?: BodyInit };
function client(options: Partial<Parameters<typeof createApp>[0]> = {}) {
  const made = createApp({ db: openFile(':memory:'), packs: loadPacks(), ...options });
  const call = (path: string, o: Call = {}) => made.app.request(`http://localhost${path}`, {
    method: o.method ?? (o.json || o.body ? 'POST' : 'GET'), body: o.json ? JSON.stringify(o.json) : o.body, headers: { host: o.host ?? 'localhost:4747', 'x-app': '1', ...o.headers },
  }, { incoming: { socket: { remoteAddress: o.ip ?? '127.0.0.1' } } });
  const get = async <T>(path: string, o?: Call): Promise<T> => { const r = await call(path, o); assert.ok(r.ok, `${path}: ${r.status} ${await r.clone().text()}`); return r.json() as Promise<T>; };
  return { ...made, call, get };
}
const waitFor = async (get: ReturnType<typeof client>['get'], id: string, status: string) => {
  for (let i = 0; i < 200; i++) { const j = await get<Job>(`/api/jobs/${id}`); if (j.status === status) return j; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('The job did not get there.');
};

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
  for (const id of ['claude', 'manual', 'calc.exe']) assert.equal((await call(`/api/agents/${id}/sign-in`, { method: 'POST' })).status, 404, `${id} is not an installed agent`);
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

test('a full day: questions, plan, session, talk, feedback, card, review', async () => {
  const { call, get } = client();
  assert.equal((await get<AppState>('/api/state')).profile, null);
  assert.equal((await call('/api/plan', { json: { useAgent: false } })).status, 409, 'no plan before the questions');
  await get('/api/profile', { method: 'PUT', json: profile });
  await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
  await get('/api/plan', { json: { useAgent: false } });

  const session = await get<Session>('/api/sessions', { json: { short: false } }), state = await get<AppState>('/api/state');
  assert.equal(state.session!.id, session.id);
  assert.ok(state.next!.title);

  const talk = await get<Talk>('/api/talks', { json: { topicId: state.next!.topicId, sessionId: session.id, mode: 'talk', prompt: 'Explain it', round: 1, seconds: 60, spoken: 48, pauses: 2, transcript: 'yesterday I finish the login page' } });
  await get(`/api/talks/${talk.id}/audio`, { method: 'PUT', body: new Uint8Array(1000).fill(7), headers: { 'content-type': 'audio/webm' } });
  const part = await call(`/api/talks/${talk.id}/audio`, { headers: { range: 'bytes=10-19' } });
  assert.deepEqual([part.status, part.headers.get('content-range'), (await part.arrayBuffer()).byteLength], [206, 'bytes 10-19/1000', 10]);
  assert.equal((await call(`/api/talks/${talk.id}/audio`, { headers: { range: 'bytes=5000-' } })).status, 416);

  const job = await get<Job>(`/api/talks/${talk.id}/feedback`, { method: 'POST' });
  assert.match((await waitFor(get, job.id, 'paste')).prompt!, /yesterday I finish the login page/);
  const feedback = { headline: 'Use the past tense.', worked: ['Short sentence.'], structure: 'Clear.', fixes: [{ said: 'I finish', better: 'Yesterday I finished the login page.', why: 'Past.', kind: 'grammar', situation: 'You report finished work', gap: '' }], improved: 'Yesterday I finished the login page.', next: 'Past tense.' };
  await get(`/api/jobs/${job.id}/answer`, { json: { text: JSON.stringify(feedback) } });
  await waitFor(get, job.id, 'done');
  assert.equal((await get<Talk[]>('/api/talks'))[0].feedback!.headline, 'Use the past tense.');

  const [card] = await get<{ id: string }[]>('/api/cards', { json: { source: 'talk', topicId: null, cards: [{ situation: 'You report finished work', gap: '', text: feedback.fixes[0].better, tip: 'Past.', said: 'I finish' }] } });
  assert.equal((await get<{ id: string }[]>('/api/review')).length, 1);
  assert.equal((await get<{ due: number }>(`/api/review/${card.id}`, { json: { grade: 3, ms: 2500 } })).due, 1, 'still learning today');

  for (const block of ['listen', 'speak', 'keep']) await get(`/api/sessions/${session.id}/block`, { json: { block, minutes: 3 } });
  const { week } = await get<{ week: AppState['week'] }>(`/api/sessions/${session.id}/finish`, { method: 'POST' });
  assert.deepEqual([week.sessions, week.minutes, week.days.filter(Boolean).length], [1, 0.8, 1]);
  assert.equal((await get<AppState>('/api/state')).next!.step, 1);
});

test('a lesson the agent writes replaces the one from the pack', async () => {
  const { get } = client();
  await get('/api/profile', { method: 'PUT', json: profile });
  await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
  const job = await get<Job>('/api/topics/rag/lesson', { method: 'POST' });
  await waitFor(get, job.id, 'paste');
  await get(`/api/jobs/${job.id}/answer`, { json: { text: JSON.stringify(lesson) } });
  await waitFor(get, job.id, 'done');
  const rag = (await get<{ id: string; lesson: { title: string }; lessonBy: string }[]>('/api/topics')).find(t => t.id === 'rag')!;
  assert.deepEqual([rag.lesson.title, rag.lessonBy], ['Test topic', 'manual']);
});

test('no MP4 is promised for a language the natural voice cannot speak', async () => {
  const { call, get } = client();
  await get('/api/profile', { method: 'PUT', json: { ...profile, target: { code: 'es-MX', name: 'Spanish' } } });
  const topic = (await get<{ id: string; lesson: unknown }[]>('/api/topics')).find(t => t.lesson)!, res = await call(`/api/topics/${topic.id}/video`, { method: 'POST' });
  assert.equal(res.status, 409);
  assert.match((await res.json() as { error: string }).error, /only speaks English/);
});

test('the style of the lessons is a setting, and every style has its own video file', async () => {
  const { call, get } = client();
  assert.equal((await get<{ settings: { look: string } }>('/api/state')).settings.look, 'text', 'plain text until you choose something else');
  assert.equal((await get<{ look: string }>('/api/settings', { method: 'PUT', json: { look: '3d' } })).look, '3d');
  assert.equal((await call('/api/settings', { method: 'PUT', json: { look: 'hologram' } })).status, 400);
  assert.equal((await get<{ settings: { look: string } }>('/api/state')).settings.look, '3d', 'a wrong style changes nothing');

  mkdirSync(join(home, 'videos'), { recursive: true });
  writeFileSync(join(home, 'videos', 'rag.mp4'), 'text'); writeFileSync(join(home, 'videos', 'rag.cartoon.mp4'), 'cartoon');
  const video = async (look: string) => { const res = await call(`/api/topics/rag/video?look=${look}`); return res.status === 200 ? await res.text() : res.status; };
  assert.deepEqual([await video('text'), await video('cartoon'), await video('3d'), await video('../../x')], ['text', 'cartoon', 404, 'text']);
});

test('wrong input is refused with words, not with a crash', async () => {
  const { call } = client();
  assert.equal((await call('/api/profile', { method: 'PUT', body: 'not json' })).status, 400);
  assert.equal((await call('/api/settings', { method: 'PUT', json: { syncDir: 'nowhere' } })).status, 400);
  assert.equal((await call('/api/clips', { json: { url: 'https://example.com' } })).status, 400);
  assert.equal((await call('/api/anki/preview', { body: 'not a zip' })).status, 400);
  assert.equal((await call('/api/import/backup', { body: 'not json' })).status, 400);
  assert.equal((await call('/api/review/nope', { json: { grade: 3, ms: 0 } })).status, 404);
  assert.equal((await call('/api/nothing/here')).status, 404);
  assert.ok(!existsSync(join(home, 'nowhere')));
});

test('a recording name cannot leave its folder', async () => {
  const { call } = client();
  writeFileSync(join(home, 'secret.webm'), 'secret');
  assert.equal((await call('/api/talks/..%2fsecret/audio')).status, 404);
  assert.equal((await call('/api/talks/..%2fsecret/audio', { method: 'PUT', body: 'x', headers: { 'content-type': 'audio/webm' } })).status, 404);
});
