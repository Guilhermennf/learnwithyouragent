// The same questions to the app on a computer and to the demo inside a page. Both must give the same answers.
import { home, lesson, profile } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/server/http.ts';
import { loadPacks } from '../src/server/packs.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile } from '../src/server/sqlite.ts';
import type { AppState, Job, Session, Talk } from '../src/shared/schema.ts';
import { demoApp } from '../src/web/local/app.ts';

ensureFolders();
type Call = { method?: string; json?: unknown; headers?: Record<string, string>; body?: BodyInit };
type Answer = (path: string, init: RequestInit) => Response | Promise<Response>;

const talkTo = (answer: Answer) => {
  const call = async (path: string, o: Call = {}) => answer(path, { method: o.method ?? (o.json || o.body ? 'POST' : 'GET'), body: o.json ? JSON.stringify(o.json) : o.body, headers: { 'x-app': '1', ...o.headers } });
  const get = async <T>(path: string, o?: Call): Promise<T> => { const r = await call(path, o); assert.ok(r.ok, `${path}: ${r.status} ${await r.clone().text()}`); return r.json() as Promise<T>; };
  return { call, get };
};
type Client = ReturnType<typeof talkTo>;
const waitFor = async (get: Client['get'], id: string, status: string) => {
  for (let i = 0; i < 200; i++) { const j = await get<Job>(`/api/jobs/${id}`); if (j.status === status) return j; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('The job did not get there.');
};

const places: Record<string, () => Promise<Client>> = {
  'on a computer': async () => { const { app } = createApp({ db: openFile(':memory:'), packs: loadPacks() }); return talkTo((path, init) => app.request(`http://localhost${path}`, { ...init, headers: { ...init.headers, host: 'localhost:4747' } }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } })); },
  'in the demo': async () => talkTo((await demoApp({ packs: loadPacks(), adapters: [] })).request),
};

for (const [place, open] of Object.entries(places)) {
  test(`${place}: a full day: questions, plan, session, talk, feedback, card, review`, async () => {
    const { call, get } = await open();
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
    const audio = await call(`/api/talks/${talk.id}/audio`);
    assert.deepEqual([audio.status, audio.headers.get('content-type'), (await audio.arrayBuffer()).byteLength], [200, 'audio/webm', 1000]);

    const job = await get<Job>(`/api/talks/${talk.id}/feedback`, { method: 'POST' });
    assert.match((await waitFor(get, job.id, 'paste')).prompt!, /yesterday I finish the login page/);
    const feedback = { headline: 'Use the past tense.', worked: ['Short sentence.'], structure: 'Clear.', fixes: [{ said: 'I finish', better: 'Yesterday I finished the login page.', why: 'Past.', kind: 'grammar', situation: 'You report finished work', gap: '' }, { said: 'I go home', better: 'I went home.', why: 'Past.', kind: 'grammar', situation: 'You talk about yesterday', gap: '' }], improved: 'Yesterday I finished the login page.', next: 'Past tense.' };
    await get(`/api/jobs/${job.id}/answer`, { json: { text: JSON.stringify(feedback) } });
    await waitFor(get, job.id, 'done');
    const [{ feedback: kept }] = await get<Talk[]>('/api/talks');
    assert.deepEqual([kept!.headline, kept!.fixes.map(f => f.said)], ['Use the past tense.', ['I finish']], 'a quote that nobody said never reaches the learner');

    const [card] = await get<{ id: string }[]>('/api/cards', { json: { source: 'talk', topicId: null, cards: [{ situation: 'You report finished work', gap: '', text: feedback.fixes[0].better, tip: 'Past.', said: 'I finish' }] } });
    assert.equal((await get<{ id: string }[]>('/api/review')).length, 1);
    assert.equal((await get<{ due: number }>(`/api/review/${card.id}`, { json: { grade: 3, ms: 2500 } })).due, 1, 'still learning today');

    for (const block of ['listen', 'speak', 'keep']) await get(`/api/sessions/${session.id}/block`, { json: { block, minutes: 3 } });
    const { week } = await get<{ week: AppState['week'] }>(`/api/sessions/${session.id}/finish`, { method: 'POST' });
    assert.deepEqual([week.sessions, week.minutes, week.days.filter(Boolean).length], [1, 0.8, 1]);
    assert.equal((await get<AppState>('/api/state')).next!.step, 1);
  });

  test(`${place}: a lesson the agent writes replaces the one from the pack`, async () => {
    const { get } = await open();
    await get('/api/profile', { method: 'PUT', json: profile });
    await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
    const job = await get<Job>('/api/topics/rag/lesson', { method: 'POST' });
    await waitFor(get, job.id, 'paste');
    await get(`/api/jobs/${job.id}/answer`, { json: { text: JSON.stringify(lesson) } });
    await waitFor(get, job.id, 'done');
    const rag = (await get<{ id: string; lesson: { title: string }; lessonBy: string }[]>('/api/topics')).find(t => t.id === 'rag')!;
    assert.deepEqual([rag.lesson.title, rag.lessonBy], ['Test topic', 'manual']);
  });

  test(`${place}: only the newest request for a plan counts`, async () => {
    const { get } = await open();
    await get('/api/profile', { method: 'PUT', json: profile });
    await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
    const ask = async () => { const { job } = await get<{ job: Job }>('/api/plan', { json: { useAgent: true } }); return waitFor(get, job.id, 'paste'); };
    const first = await ask();
    await ask();
    assert.equal((await waitFor(get, first.id, 'error')).error, 'Cancelled');
  });

  test(`${place}: cards need no notes, then they hold the words that people use most`, async () => {
    const { get } = await open();
    await get('/api/profile', { method: 'PUT', json: { ...profile, target: { code: 'fr-FR', name: 'French' }, packId: '' } });
    await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
    const about = async (notes?: string) => (await waitFor(get, (await get<Job>('/api/cards/draft', { json: { notes } })).id, 'paste')).prompt!;
    assert.match(await about(), /most used words of French/);
    assert.match(await about('la gare = the station'), /la gare = the station/);
  });

  test(`${place}: a wrong setting changes nothing`, async () => {
    const { call, get } = await open(), look = async () => (await get<AppState>('/api/state')).settings.look;
    assert.equal(await look(), 'text', 'plain text until you choose something else');
    assert.equal((await get<{ look: string }>('/api/settings', { method: 'PUT', json: { look: '3d' } })).look, '3d');
    assert.equal((await call('/api/settings', { method: 'PUT', json: { look: 'hologram' } })).status, 400);
    assert.equal(await look(), '3d');
  });

  test(`${place}: wrong input is refused with words, not with a crash`, async () => {
    const { call } = await open();
    assert.equal((await call('/api/profile', { method: 'PUT', body: 'not json' })).status, 400);
    assert.equal((await call('/api/settings', { method: 'PUT', json: { syncDir: 'nowhere' } })).status, 400);
    assert.equal((await call('/api/clips', { json: { url: 'https://example.com' } })).status, 400);
    assert.equal((await call('/api/anki/preview', { body: 'not a zip' })).status, 400);
    assert.equal((await call('/api/import/backup', { body: 'not json' })).status, 400);
    assert.equal((await call('/api/review/nope', { json: { grade: 3, ms: 0 } })).status, 404);
    assert.equal((await call('/api/nothing/here')).status, 404);
    assert.ok(!existsSync(join(home, 'nowhere')));
  });
}
