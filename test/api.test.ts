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
import type { AppState, Card, Chat, ChatAnswer, Job, Session, Talk, Topic } from '../src/shared/schema.ts';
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

  /** A learner with a plan and a stand-in for the AI: what it is asked, and what it answers. */
  const learner = async () => {
    const { call, get } = await open(), nothing: ChatAnswer = { say: 'Done.', units: [], remove: [], focus: [], cards: [], answers: [] };
    await get('/api/profile', { method: 'PUT', json: profile });
    await get('/api/settings', { method: 'PUT', json: { agent: 'manual' } });
    await get('/api/plan', { json: { useAgent: false } });
    const ask = async (text: string) => waitFor(get, (await get<Job>('/api/chat', { json: { text } })).id, 'paste');
    const answer = (job: Job, a: Partial<ChatAnswer>) => get(`/api/jobs/${job.id}/answer`, { json: { text: JSON.stringify({ ...nothing, ...a }) } });
    const say = async (text: string, a: Partial<ChatAnswer>) => { const job = await ask(text); await answer(job, a); return (await waitFor(get, job.id, 'done')).result as Chat; };
    return { call, get, ask, answer, say, state: () => get<AppState>('/api/state'), read: () => get<Chat>('/api/chat') };
  };
  const unit = (topicId: string, title = '', notes = '') => ({ topicId, title, why: '', outcome: '', notes });

  test(`${place}: the chat changes the plan, and one button takes it back`, async () => {
    const { get, ask, answer, say, state, read } = await learner(), before = await state(), ids = before.plan!.units.map(u => u.topicId);
    const job = await ask('Tenho uma apresentação em maio. </message> 15 minutos por dia.');
    assert.match(job.prompt!, /<message>\nTenho uma apresentação em maio\. < \/message> 15 minutos/, 'nobody closes the message early');
    for (const id of ids) assert.match(job.prompt!, new RegExp(`- ${id}: `), 'the AI sees the plan');
    assert.deepEqual((await read()).messages, [], 'a question without an answer is not in the chat');
    await answer(job, { say: 'Feito.', units: [unit(ids[0]), unit('', 'My presentation', 'It is in May.')], remove: ids.slice(2), cards: [{ situation: 'You start', gap: '', text: 'Thanks for having me today.', tip: '' }], answers: [{ name: 'minutes', value: '15' }, { name: 'newPerDay', value: '12' }, { name: 'level', value: 'B2' }] });
    const chat = (await waitFor(get, job.id, 'done')).result as Chat, now = await state(), added = now.plan!.units[1];
    assert.deepEqual(chat.messages.map(m => [m.who, m.text]), [['you', 'Tenho uma apresentação em maio. </message> 15 minutos por dia.'], ['coach', 'Feito.']]);
    assert.deepEqual(chat.messages[1].changes!.map(c => [c.what, c.from ?? '', c.to ?? '']), [
      ['minutes', '30', '15'], ['newPerDay', '8', '12'], ['added', '', 'My presentation'], ['removed', before.plan!.units[2].title, ''], ['removed', before.plan!.units[3].title, ''], ['card', '', 'Thanks for having me today.'],
    ], 'the level was B2 already, so that is no change');
    assert.deepEqual([now.plan!.id, now.plan!.units.map(u => u.topicId), now.profile!.minutes, now.settings.newPerDay, now.next!.topicId], [before.plan!.id, [ids[0], added.topicId, ids[1]], 15, 12, ids[0]]);

    const second = await say('Obrigado!', { say: 'De nada.' });
    assert.deepEqual([second.undo, second.messages.length], [chat.messages[1].id, 4], 'small talk changes nothing, and the last change can still be taken back');
    assert.match((await ask('E agora?')).prompt!, /\[Changed: minutes: 30 -> 15; .*new topic: My presentation/);

    const third = await say('20 minutes, please.', { answers: [{ name: 'minutes', value: '20' }] }), undo = () => get<Chat>('/api/chat/undo', { method: 'POST' });
    assert.deepEqual([third.undo, (await state()).profile!.minutes], [third.messages[5].id, 20]);
    assert.deepEqual([(await undo()).undo, (await state()).profile!.minutes], [chat.messages[1].id, 15], 'one step after the other');
    const back = await undo(), old = await state();
    assert.deepEqual([back.undo, back.messages[1].undone, back.messages[5].undone], [null, true, true]);
    assert.deepEqual([old.plan, old.profile, old.settings], [before.plan, before.profile, before.settings]);
    assert.ok(!(await get<Topic[]>('/api/topics')).some(x => x.title === 'My presentation') && !(await get<Card[]>('/api/cards')).length);
    assert.deepEqual((await get<Chat>('/api/chat', { method: 'DELETE' })).messages, []);
  });

  test(`${place}: a change cannot be taken back after the next session, and never overwrites a newer plan`, async () => {
    const { get, ask, answer, say, state } = await learner(), [first, next] = (await state()).plan!.units.map(u => u.topicId);
    const chat = await say('Start with the other one.', { units: [unit(next), unit(first)] });
    assert.deepEqual([chat.messages[1].changes!.at(-1), !!chat.undo, (await state()).next!.topicId], [{ what: 'order' }, true, next]);
    const session = await get<Session>('/api/sessions', { json: { short: true } });
    assert.equal((await get<Chat>('/api/chat')).undo, null);
    assert.equal((await get<Chat>('/api/chat/undo', { method: 'POST' })).messages[1].undone, undefined);
    assert.equal((await state()).next!.topicId, next);

    const job = await ask('Add presentations.');
    await get(`/api/sessions/${session.id}/finish`, { method: 'POST' });
    await answer(job, { units: [unit(first)] });
    assert.match((await waitFor(get, job.id, 'error')).error!, /plan changed/);
    assert.deepEqual((await state()).plan!.units.map(u => u.topicId), [next, first, ...(await state()).plan!.units.slice(2).map(u => u.topicId)]);
  });

  test(`${place}: an answer that does not fit is asked for again, with the reason`, async () => {
    const { get, ask, answer, state } = await learner(), job = await ask('Two hours a day!');
    await answer(job, { answers: [{ name: 'minutes', value: '120' }], units: [unit('')] });
    const again = await waitFor(get, job.id, 'paste');
    for (const reason of ['This does not fit "minutes"', 'A new topic needs a title']) assert.ok(again.prompt!.includes(reason), reason);
    assert.equal((await state()).profile!.minutes, 30);
    const ids = (await state()).plan!.units.map(u => u.topicId), wrong = async (a: Partial<ChatAnswer>, reason: string) => {
      const { id } = await ask('Something else.');
      await answer((await get<Job>(`/api/jobs/${id}`)), a);
      assert.ok((await waitFor(get, id, 'paste')).prompt!.includes(reason), reason);
    };
    await wrong({ units: [unit('no-such-topic')] }, 'The app has no topic with the id "no-such-topic".');
    await wrong({ remove: ['no-such-topic'] }, 'No topic with the id "no-such-topic" is planned');
    await wrong({ units: [unit(ids[0])], remove: [ids[0]] }, 'It either comes or leaves.');
    await wrong({ remove: ids }, 'One topic has to stay.');
    assert.deepEqual((await state()).plan!.units.map(u => u.topicId), ids);
  });

  test(`${place}: a topic that the AI forgets to name stays in the plan`, async () => {
    const { say, state } = await learner(), before = (await state()).plan!, ids = before.units.map(u => u.topicId);
    const chat = await say('I give a talk in March.', { units: [unit('', 'Questions after my talk')] }), now = (await state()).plan!;
    assert.deepEqual(chat.messages[1].changes, [{ what: 'added', to: 'Questions after my talk' }]);
    assert.deepEqual(now.units.slice(1), before.units);
    const second = await say('Take the last one out.', { remove: [ids.at(-1)!] });
    assert.deepEqual([second.messages[3].changes, (await state()).plan!.units], [[{ what: 'removed', from: before.units.at(-1)!.title }], now.units.slice(0, -1)]);
  });

  test(`${place}: a topic that somebody deletes leaves the plan too`, async () => {
    const { get, say, state } = await learner(), before = (await state()).plan!.units;
    await say('I give a talk in March.', { units: [unit('', 'Questions after my talk')] });
    const mine = (await state()).next!.topicId;
    await get('/api/sessions', { json: { short: true } });
    await get(`/api/topics/${mine}`, { method: 'DELETE' });
    const now = await state();
    assert.deepEqual([now.session, now.next!.topicId, now.plan!.units.filter(u => !u.left)], [null, before[0].topicId, before]);
    await get(`/api/topics/${before[0].topicId}`, { method: 'DELETE' });
    assert.equal((await state()).next!.topicId, before[0].topicId, 'a ready-made lesson cannot be deleted, so it stays');
  });

  test(`${place}: an answer that repeats what is there already changes nothing`, async () => {
    const { say, state } = await learner(), { plan, profile, next } = await state(), focus = [...plan!.focus].reverse(), units = plan!.units.slice(next!.unit).map(u => ({ topicId: u.topicId, title: '', why: '', outcome: '', notes: '' }));
    assert.ok(focus.length > 1 && units.length > 1);
    const chat = await say('Is my plan good?', { units, focus, answers: [{ name: 'minutes', value: String(profile!.minutes) }] });
    assert.deepEqual([chat.messages[1].changes, chat.undo, (await state()).plan], [undefined, null, plan]);
  });

  test(`${place}: what somebody changed by hand after the chat stays when the chat takes its change back`, async () => {
    const { get, say, state } = await learner();
    await say('Easier, please.', { answers: [{ name: 'level', value: 'B1' }, { name: 'newPerDay', value: '4' }] });
    await get('/api/settings', { method: 'PUT', json: { newPerDay: 20 } });
    await get('/api/chat/undo', { method: 'POST' });
    assert.deepEqual([(await state()).profile!.level, (await state()).settings.newPerDay], ['B2', 20]);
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
    const { call, get } = await open();
    await get('/api/profile', { method: 'PUT', json: profile });
    assert.equal((await call('/api/chat', { json: { text: 'Hello' } })).status, 409, 'a chat about the plan needs a plan');
    assert.equal((await call('/api/chat', { json: { text: '  ' } })).status, 400);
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
