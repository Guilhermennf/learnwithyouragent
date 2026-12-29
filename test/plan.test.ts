import { profile } from './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openFile } from '../src/server/sqlite.ts';
import { PATTERNS, planStore } from '../src/core/plan.ts';
import { topicStore } from '../src/core/topics.ts';
import { loadPacks } from '../src/server/packs.ts';
import { NO_RECORDINGS, talkStore } from '../src/core/talks.ts';
import { blockMinutes } from '../src/shared/drills.ts';
import { PURPOSE_INFO } from '../src/shared/purposes.ts';

const DAY = 86_400_000, none = { due: 0, fresh: 0 }, some = { due: 4, fresh: 2 };
function setup(changes = {}) {
  const db = openFile(':memory:');
  db.kv.set('profile', { ...profile, ...changes });
  const topics = topicStore(db, loadPacks()), plans = planStore(db, topics);
  plans.save(plans.starter(plans.profile()!), 'starter');
  return { db, topics, plans };
}

test('the starter plan needs no agent and begins with what the learner asked for', () => {
  const { plans, topics } = setup({ topics: ['rag', 'Event sourcing'] }), plan = plans.current()!;
  assert.equal(plan.units.length, 4);
  assert.equal(plan.units[0].topicId, 'rag');
  assert.equal(plan.units[1].title, 'Event sourcing');
  assert.ok(topics.get(plan.units[1].topicId), 'an unknown topic is created');
});

test('the plan follows what the language is for', () => {
  const titles = (changes: object) => setup(changes).plans.current()!.units.map(u => u.title), first = (purpose: keyof typeof PURPOSE_INFO) => PURPOSE_INFO[purpose].topics[0][0];
  const spanish = { target: { code: 'es-ES', name: 'Spanish' }, packId: '' };
  assert.deepEqual(titles({ ...spanish, purposes: ['travel'] }), PURPOSE_INFO.travel.topics.map(([title]) => title), 'nobody who learns for a holiday gets the words of an office');
  assert.deepEqual(titles({ ...spanish, purposes: ['travel', 'exam'] }).slice(0, 2), [first('travel'), first('exam')], 'two goals take turns');
  assert.equal(titles({ ...spanish, level: 'A1', purposes: ['software'] })[0], first('daily'), 'a beginner starts with everyday life');
  assert.ok(setup({ purposes: ['software'] }).plans.current()!.units.every(u => u.topicId), 'English for software has ready-made lessons');
});

test('the plan moves by finished sessions, and days off change nothing', () => {
  const { db, plans } = setup();
  for (let i = 0; i < 5; i++) {
    assert.deepEqual([plans.next()!.unit, plans.next()!.step, plans.next()!.drill], [0, i, PATTERNS[5][i]]);
    const s = plans.start(false, some)!;
    plans.finish(s.id);
    db.run('UPDATE sessions SET started_at = started_at - ?, finished_at = finished_at - ?', 9 * DAY, 9 * DAY); // nine days pass
  }
  assert.deepEqual([plans.next()!.unit, plans.next()!.step], [1, 0]);
});

test('changing the number of sessions for each topic keeps the learner where they are', () => {
  const { db, plans } = setup(), finish = (n: number) => { for (let i = 0; i < n; i++) plans.finish(plans.start(false, none)!.id); }, at = () => { const n = plans.next()!; return [n.unit, n.drill, n.steps]; };
  const want = (sessionsPerUnit: number) => db.kv.set('profile', { ...plans.profile(), sessionsPerUnit });
  finish(2); want(7);
  assert.deepEqual(at(), [0, 'roleplay', 7]);
  finish(2); assert.deepEqual(at(), [0, 'write', 7]);
  want(3); assert.deepEqual(at(), [1, 'talk', 3], 'everything the short pattern asks for is done');
  want(7); finish(3); assert.deepEqual(at(), [1, 'talk', 7], 'the longer pattern goes back for what is still open');
  want(5); finish(5); want(7);
  assert.deepEqual(at(), [2, 'talk', 7], 'a closed topic is not opened again');
});

test('the same session finished on two computers counts once', () => {
  const { db, plans } = setup(), s = plans.start(false, none)!;
  plans.finish(s.id);
  db.put('sessions', { ...db.get('SELECT * FROM sessions WHERE id = ?', s.id)!, id: 'the-other-computer' });
  assert.deepEqual([plans.next()!.unit, plans.next()!.step], [0, 1]);
});

test('an abandoned session is offered again the next day, with the same step', () => {
  const { db, plans } = setup(), first = plans.start(false, some)!;
  assert.equal(plans.start(false, some)!.id, first.id, 'the same day continues it');
  db.run('UPDATE sessions SET started_at = started_at - ?', 2 * DAY);
  assert.equal(plans.open(), null);
  const second = plans.start(false, some)!;
  assert.notEqual(second.id, first.id);
  assert.equal(second.step, first.step);
});

test('a busy day can turn the open session into a short one', () => {
  const { plans } = setup(), long = plans.start(false, some)!, short = plans.start(true, some)!;
  assert.equal(short.id, long.id);
  assert.equal(Object.values(short.minutes).reduce((a, b) => a + b, 0), 10);
});

test('with no cards to review, that time goes to speaking', () => {
  const { plans } = setup(), s = plans.start(false, none)!;
  assert.equal(s.minutes.recall, 0);
  assert.equal(s.done.recall, 0);
  for (const total of [10, 20, 30, 45, 60]) for (const cards of [true, false]) {
    const m = blockMinutes(total, false, cards);
    assert.equal(m.recall + m.listen + m.speak + m.keep, total);
    assert.ok(m.speak >= m.listen, `speaking gets the most time at ${total} minutes`);
  }
});

test('after the last unit there is nothing left, and a new plan skips finished topics', () => {
  const { plans } = setup({ sessionsPerUnit: 3 });
  for (let i = 0; i < 12; i++) plans.finish(plans.start(true, none)!.id);
  assert.equal(plans.next(), null);
  const old = new Set(plans.current()!.units.map(u => u.topicId)), fresh = plans.starter(plans.profile()!);
  assert.ok(fresh.units.every(u => !old.has(u.topicId)));
});

/** Topics by their id, the way an AI sends them. */
const list = (...ids: string[]) => ids.map(topicId => ({ topicId, title: '', why: '', outcome: '', notes: '' }));
const at = (plans: ReturnType<typeof setup>['plans']) => { const n = plans.next(); return n && [n.topicId, n.drill]; };

test('new topics come where the AI puts them, and nothing that was planned or finished gets lost', () => {
  const { plans, topics } = setup({ topics: ['stand-ups', 'rag', 'meetings'], purposes: ['software'] }), id = plans.current()!.id;
  for (let i = 0; i < 2; i++) plans.finish(plans.start(false, none)!.id);
  const r = plans.change([...list('stand-ups'), { topicId: '', title: 'My presentation', why: 'It is in May.', outcome: 'Open the talk', notes: 'The team asks questions at the end.' }, ...list('meetings', 'meetings')])!;
  const plan = plans.current()!, [, mine] = plan.units;
  assert.equal(plan.id, id, 'still the same plan');
  assert.deepEqual(plan.units.slice(0, 4).map(u => u.title), ['Stand-ups and quick updates', 'My presentation', topics.get('meetings')!.title, topics.get('rag')!.title], 'no topic twice, and what nobody named comes behind');
  assert.deepEqual([topics.get(mine.topicId)!.notes, r.made], ['The team asks questions at the end.', [mine.topicId]], 'the lesson is written from what the learner told');
  assert.deepEqual(at(plans), ['stand-ups', 'roleplay']);
  assert.equal(plan.units[0].why, 'You asked for this one.', 'what the AI leaves empty stays');
  for (let i = 0; i < 3; i++) plans.finish(plans.start(false, none)!.id);
  assert.deepEqual(at(plans), [mine.topicId, 'talk']);
  assert.equal(plans.change(list('nobody-knows-this')), null, 'an id that the AI made up changes nothing');
  assert.equal(plans.change(list(mine.topicId)), null, 'the order that is there already is no change');
});

test('a topic that is put aside comes back and goes on where it stopped', () => {
  const { db, plans } = setup({ topics: ['stand-ups', 'rag', 'meetings'], purposes: ['software'] }), titles = () => plans.current()!.units.filter(u => !u.left).map(u => u.topicId), one = () => plans.finish(plans.start(false, none)!.id);
  one(); one(); one();
  const running = plans.start(false, none)!;
  plans.change(list('rag'), plans.current()!.units.slice(2).map(u => u.topicId));
  assert.equal(plans.open(), null, 'the open session was about the other topic');
  assert.deepEqual([titles(), at(plans)], [['rag', 'stand-ups'], ['rag', 'talk']]);
  assert.ok(db.get<{ deleted_at: number }>('SELECT deleted_at FROM sessions WHERE id = ?', running.id)!.deleted_at);
  assert.match(plans.history(), /Units finished: none\. Sessions finished: 3\.\nIn progress: .*RAG.*, 0 of 5 sessions done\. Planned before, but not started: Stand-ups/);
  one();
  plans.change(list('meetings'));
  assert.deepEqual([titles(), at(plans)], [['meetings', 'rag', 'stand-ups'], ['meetings', 'talk']]);
  for (let i = 0; i < 5; i++) one();
  assert.deepEqual(at(plans), ['rag', 'respond']);
  for (let i = 0; i < 4; i++) one();
  assert.deepEqual(at(plans), ['stand-ups', '432']);
  one(); one();
  assert.equal(plans.next(), null);
  plans.change(list('stand-ups', 'ai-agents'));
  assert.deepEqual(at(plans), ['stand-ups', 'talk'], 'a topic that was finished starts again from the beginning');
  assert.equal(plans.week().sessions, 15, 'every session still counts');
});

test('a topic that was removed can return later', () => {
  const { plans } = setup({ topics: ['stand-ups', 'rag'], purposes: ['software'] });
  plans.finish(plans.start(false, none)!.id);
  plans.change([], ['stand-ups']);
  assert.ok(plans.current()!.units[0].left, 'out of sight, but its session still points to it');
  assert.deepEqual(at(plans), ['rag', 'talk']);
  plans.change(list('rag', 'stand-ups'));
  const back = plans.current()!.units[2];
  assert.deepEqual([back.topicId, back.left, back.before], ['stand-ups', undefined, ['talk']]);
  const fresh = setup({ topics: ['stand-ups', 'rag'], purposes: ['software'] }).plans;
  fresh.change(list('meetings'), fresh.current()!.units.map(u => u.topicId));
  assert.deepEqual(fresh.current()!.units.map(u => u.topicId), ['meetings'], 'without a session there is nothing to keep');
  const inside = fresh.start(false, none)!;
  fresh.change(list('rag'), ['meetings']);
  assert.deepEqual([fresh.open(), at(fresh)], [null, ['rag', 'talk']]);
  fresh.finish(inside.id);
  assert.deepEqual([fresh.week().sessions, at(fresh)], [1, ['rag', 'talk']], 'who was in the middle of it can still finish, and the day counts');
  fresh.change([], ['rag']);
  assert.equal(fresh.next(), null, 'with no topic left it is time for a new plan');
});

test('the week counts minutes of the learner speaking', () => {
  const { db, plans } = setup(), talks = talkStore(db, NO_RECORDINGS);
  const talk = { topicId: null, sessionId: null, mode: 'talk' as const, prompt: 'x', round: 1, pauses: 0, transcript: 'one two three' };
  talks.add({ ...talk, seconds: 90, spoken: 60 });
  talks.add({ ...talk, seconds: 30, spoken: 90 }); // nobody speaks longer than the recording
  assert.equal(plans.week().minutes, 1.5);
});
