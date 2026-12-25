import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemCues, turnSeconds } from '../src/shared/cues.ts';
import { compareSpoken, makeGap, sentences } from '../src/shared/text.ts';

const missed = (target: string, heard: string) => compareSpoken(target, heard).words.filter(w => !w.ok).map(w => w.word);

test('a sentence said well has no missed words, however the recognizer writes it', () => {
  assert.deepEqual(missed("I'm blocked, so I can't merge the 2 pull requests.", 'I am blocked so I cannot merge the two pull requests'), []);
  assert.deepEqual(missed("Let's talk about the trade-offs.", 'lets talk about the tradeoffs'), []);
  assert.equal(compareSpoken('We shipped it.', 'We shipped it').score, 1);
});

test('missing and wrong words are marked, extra words are not punished', () => {
  assert.deepEqual(missed('We retrieve the documents before the model answers.', 'we retrieve documents before the model answer'), ['the', 'answers.']);
  assert.deepEqual(missed('The build is broken.', 'um well the build is uh broken you know'), []);
  assert.equal(compareSpoken('One two three four.', '').score, 0);
});

test('the gap always comes from the real sentence', () => {
  const text = 'I need access to the test database before I can continue.';
  assert.equal(makeGap(text, 'I need ____ to the test ____ before I can continue.'), 'I need ____ to the test ____ before I can continue.');
  for (const bad of ['', 'A completely different ____ sentence', text, '____ ____ ____ ____ ____ ____ ____ ____ ____ ____ ____']) {
    const gap = makeGap(text, bad), hidden = gap.split(' ').filter(w => w.startsWith('____')).length;
    assert.ok(hidden >= 1 && hidden <= 5, `${hidden} gaps in "${gap}"`);
    assert.equal(gap.split(' ').length, text.split(' ').length);
  }
  assert.ok(makeGap('We ship on Friday.', 'We ship on ____').endsWith('____.'), 'keeps the final period');
});

test('sentences are split for the voice', () => assert.deepEqual(sentences('It works. Does it scale? Yes!'), ['It works.', 'Does it scale?', 'Yes!']));

test('scene items appear when the narrator says them, in order', () => {
  const scene = { kind: 'flow' as const, heading: 'How RAG works', items: ['Search documents', 'Pick passages', 'Write the answer'], right: [], labels: [], say: '' };
  const { items } = itemCues(scene, [
    { text: 'First we search the documents.', start: 0, end: 2 }, { text: 'Then we pick the best passages.', start: 2.2, end: 4.5 }, { text: 'Finally the model writes the answer.', start: 5, end: 7 },
  ]);
  assert.ok(items[0] < 2 && items[1] > 2 && items[1] < 4.5 && items[2] > 4.9, items.join(', '));
  assert.deepEqual([...items].sort((a, b) => a - b), items);
});

test('only a quote leaves silence for the learner', () => {
  const base = { heading: 'The main point is speed.', items: [], right: [], labels: [], say: 'x' };
  assert.ok(turnSeconds({ ...base, kind: 'quote' }) > 3);
  assert.equal(turnSeconds({ ...base, kind: 'points' }), 0);
});

test('in a comparison each side appears while the narrator talks about it', () => {
  const scene = { kind: 'compare' as const, heading: 'Explain it for the listener', labels: ['Engineer', 'Client'], items: ['Focus on the pipeline', 'Name search and context'], right: ['Focus on the benefit', 'Say answers use chosen information'], say: '' };
  const c = itemCues(scene, [
    { text: 'For an engineer, name the search and the context.', start: 0, end: 4 },
    { text: 'For a client, focus on the benefit: answers can use chosen information.', start: 4.3, end: 10 },
  ]);
  assert.equal(c.split, 4.3);
  assert.ok(c.items.every(t => t < 4.3), 'the left side is there before the voice moves on');
  assert.ok(c.right.every(t => t >= 4.1));
  const unclear = itemCues({ ...scene, labels: ['Known', 'Not known yet'] }, [{ text: 'Separate what you know from what you do not.', start: 0, end: 4 }]);
  assert.equal(unclear.split, null);
});
