import './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardStore, humanInterval } from '../src/core/cards.ts';
import { openFile } from '../src/server/sqlite.ts';

const setup = () => { const db = openFile(':memory:'); return { db, cards: cardStore(db) }; };
const phrase = (n: number) => ({ situation: 'You give an update', gap: '', text: `Today I will finish task number ${n} for the team.`, tip: 'Stress "finish".' });
const DAY = 86_400_000;

test('a new card asks for a sentence and hides its key words', () => {
  const { cards } = setup(), card = cards.fromPhrase(phrase(1), { source: 'lesson', topicId: 'stand-ups' });
  assert.equal(card.front, 'You give an update');
  assert.ok(card.hint.includes('____'));
  assert.equal(card.back, phrase(1).text);
  assert.equal(cards.fromPhrase({ ...phrase(1), situation: 'Again' }, { source: 'talk' }).id, card.id, 'the same sentence is never added twice');
});

test('new cards are limited per day, reviews are not', () => {
  const { db, cards } = setup();
  db.settings.set({ newPerDay: 3 });
  for (let i = 0; i < 10; i++) cards.fromPhrase(phrase(i), { source: 'lesson' });
  assert.deepEqual(cards.counts(), { due: 0, fresh: 3 });
  const first = cards.queue()[0];
  cards.review(first.id, 4);
  assert.equal(cards.counts().fresh, 2);
});

test('better answers mean longer intervals', () => {
  const { cards } = setup();
  cards.fromPhrase(phrase(1), { source: 'you' });
  const [card] = cards.queue();
  assert.equal(card.next.length, 4);
  const easy = cards.review(card.id, 4)!;
  assert.equal(easy.state, 2);
  assert.ok(easy.due > Date.now() + DAY, 'an automatic answer comes back after days');
  assert.equal(cards.counts().due, 0);
});

test('a card you could not say comes back in the same session, and undo restores it', () => {
  const { cards } = setup();
  cards.fromPhrase(phrase(1), { source: 'you' });
  const [card] = cards.queue(), after = cards.review(card.id, 1)!;
  assert.ok(after.due < Date.now() + 20 * 60_000);
  assert.equal(cards.queue().length, 1, 'nothing else to do, so it is brought forward');
  const back = cards.undo()!;
  assert.deepEqual([back.state, back.reps, back.lapses], [0, 0, 0]);
  assert.equal(cards.undo(), null);
});

test('intervals read like a person wrote them', () => {
  assert.deepEqual([60_000, 45 * 60_000, 3 * 3_600_000, 3 * DAY, 90 * DAY, 400 * DAY].map(humanInterval), ['1 min', '45 min', '3 h', '3 d', '3 mo', '1.1 y']);
});
