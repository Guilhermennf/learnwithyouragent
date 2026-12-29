import './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SAMPLE_PROFILE, sampleBackup, sampleChat } from '../src/shared/sample.ts';
import { FeedbackSchema, ProfileSchema } from '../src/shared/schema.ts';
import { cardStore } from '../src/core/cards.ts';
import { openFile } from '../src/server/sqlite.ts';
import { planStore } from '../src/core/plan.ts';
import { mergeAll } from '../src/core/backup.ts';
import { NO_RECORDINGS, talkStore } from '../src/core/talks.ts';
import { topicStore } from '../src/core/topics.ts';
import { loadPacks } from '../src/server/packs.ts';

test('the invented learner opens on every day of the week, at the start of a topic', () => {
  assert.deepEqual(ProfileSchema.parse(SAMPLE_PROFILE), SAMPLE_PROFILE);
  const db = openFile(':memory:'), topics = topicStore(db, loadPacks()), plans = planStore(db, topics), cards = cardStore(db), talks = talkStore(db, NO_RECORDINGS);
  const now = Date.now();
  assert.ok(mergeAll(db, sampleBackup(now)) > 40);
  const next = plans.next()!;
  assert.deepEqual([next.topicId, next.unit, next.step, next.drill], ['explain-a-system', 2, 0, 'talk'], 'a lesson and one talk, the easiest session to look at');
  assert.ok(plans.current()!.units.every(u => topics.get(u.topicId)?.lesson), 'every topic of the plan has a lesson');
  assert.deepEqual(cards.counts(), { due: 5, fresh: 3 });
  assert.equal(talks.list().length, 11);
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/ +/g, ' ').trim();
  for (const t of talks.list()) {
    assert.ok(t.wpm >= 50 && t.wpm <= 100 && t.spoken < t.seconds, `a believable talk: ${t.wpm} words a minute`);
    if (t.feedback) for (const f of FeedbackSchema.parse(t.feedback).fixes) assert.ok(plain(t.transcript).includes(plain(f.said)), `really said: ${f.said}`);
  }
  const weeks = talks.weekly(8).map(w => w.minutes);
  assert.ok(weeks.filter(m => m > 0).length >= 5, `the chart has something to show: ${weeks}`);
  assert.equal(mergeAll(db, sampleBackup(now)), 0, 'opening it twice changes nothing');
});

test('what the AI changed in the example chat is really in the plan and in the cards', () => {
  const { plans, cards } = sampleBackup().tables, [asked, answered] = sampleChat(), [topic, card] = answered.changes!;
  assert.deepEqual([asked.who, answered.who, topic.what, card.what], ['you', 'coach', 'added', 'card']);
  assert.equal(JSON.parse(plans[0].body).units.at(-1).title, topic.to, 'after the next topic, as the answer says');
  assert.ok(cards.some(c => c.back === card.to));
});

test('its last talk was today, on every day and at every hour', () => {
  for (let hour = 0; hour < 24 * 8; hour += 5) {
    const now = Date.UTC(2026, 11, 20) + hour * 3_600_000, newest = Math.max(...sampleBackup(now).tables.talks.map(t => t.created_at));
    assert.ok(newest < now && newest > now - 86_400_000, new Date(now).toISOString());
  }
});
