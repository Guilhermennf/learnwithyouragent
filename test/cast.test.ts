import './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentSchema } from '../src/core/agents.ts';
import { loadPacks } from '../src/server/packs.ts';
import { itemCues, turnSeconds, type Mark } from '../src/shared/cues.ts';
import { PICTURES, pictureFor } from '../src/shared/pictures.ts';
import { LessonSchema, type Scene } from '../src/shared/schema.ts';
import { sentences } from '../src/shared/text.ts';
import { act, places, type Act, type Moment } from '../src/web/cast/acting.ts';
import { ART } from '../src/web/cast/art.ts';
import { personFor } from '../src/web/cast/people.ts';

const lessons = loadPacks().flatMap(p => p.topics.flatMap(t => (t.lesson ? [{ id: t.id, lesson: t.lesson }] : [])));

/** About the time a voice needs. The exact times do not matter here, only their order. */
function narration(scene: Scene): Mark[] {
  let at = 0;
  return sentences(scene.say).map(text => { const start = at, end = start + text.length / 14; at = end + 0.25; return { text, start, end }; });
}
/** Words sit left of the characters on a wide screen, and below them on a phone. */
const spotsOf = (scene: Scene, height: number) => (scene.kind === 'compare' ? [0, 1] : scene.items).map((_, i) => ({ x: height > 100 ? 60 : 48, y: height > 100 ? 70 + i * 10 : 18 + i * 8 }));
function* moments(height: number): Generator<{ where: string; m: Moment }> {
  for (const { id, lesson } of lessons) for (const [n, scene] of lesson.scenes.entries()) {
    const marks = narration(scene), cues = itemCues(scene, marks), end = marks.at(-1)!.end, spots = spotsOf(scene, height), wait = turnSeconds(scene);
    for (let t = 0; t < end + wait + 1; t += 0.2) yield { where: `${id}, scene ${n + 1}, second ${t.toFixed(1)}`, m: { scene, cues, marks, t, clock: t + n * 7, turn: wait && t > end ? Math.min(1, (t - end) / wait) : null, spots, height } };
  }
}
const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []);

for (const [name, height] of [['a wide screen', 56.25], ['a phone', 125]] as const) {
  test(`on ${name}, the characters stay in the picture during every lesson of the pack`, () => {
    for (const { where, m } of moments(height)) {
      const a = act(m);
      assert.ok(numbers(a).every(Number.isFinite), `${where}: a number is missing`);
      for (const h of a.hands) assert.ok(h.x > 0 && h.x < 99 && h.y > 0 && h.y < height, `${where}: a hand is at ${h.x.toFixed(1)}, ${h.y.toFixed(1)}`);
      assert.ok(a.coach.x > a.room.x && a.coach.x < a.room.x + a.room.width && a.coach.y > a.room.y && a.coach.y < a.room.y + a.room.height, `${where}: the coach left the room`);
      if (a.card) assert.ok(a.card.x + a.card.size / 2 < 100 && a.card.x - a.card.size / 2 > a.room.x, `${where}: the picture card is cut off`);
      for (const f of [a.coach.face, a.guest?.face]) if (f) assert.ok([f.open, f.wide, f.blink, f.happy].every(x => x >= 0 && x <= 1), `${where}: a face went too far`);
    }
  });

  test(`on ${name}, nobody jumps from one picture of a video to the next`, () => {
    let last: { scene?: Scene; a?: Act } = {};
    for (const { id, lesson } of lessons.slice(0, 3)) for (const scene of lesson.scenes) {
      const marks = narration(scene), cues = itemCues(scene, marks), spots = spotsOf(scene, height), end = marks.at(-1)!.end, wait = turnSeconds(scene);
      for (let f = 0; f < (end + wait) * 30; f++) {
        const t = f / 30, a = act({ scene, cues, marks, t, clock: t, turn: wait && t > end ? (t - end) / wait : null, spots, height });
        if (last.a && last.scene === scene) for (const [i, h] of a.hands.entries()) assert.ok(Math.hypot(h.x - last.a.hands[i].x, h.y - last.a.hands[i].y) < 12, `${id}, "${scene.heading}", second ${t.toFixed(2)}: hand ${i} jumps`);
        last = { scene, a };
      }
    }
  });
}

test('the same moment always looks the same, so several browsers can draw one video together', () => {
  let n = 0;
  for (const { m } of moments(56.25)) if (n++ % 9 === 0) assert.deepEqual(act(m), act(structuredClone(m)));
});

test('the coach points at the line the narrator is talking about', () => {
  const scene = lessons.flatMap(l => l.lesson.scenes).find(s => s.kind === 'points' && s.items.length === 3)!, marks = narration(scene), cues = itemCues(scene, marks), spots = spotsOf(scene, 56.25);
  for (const [i, at] of cues.items.entries()) {
    const until = cues.items[i + 1] ?? Infinity, t = at + 0.5;
    if (until - 0.3 < t) continue; // the next line comes too soon to look at this one
    const [hand] = act({ scene, cues, marks, t, clock: 0, turn: null, spots, height: 56.25 }).hands;
    assert.equal(hand.shape, 'point');
    assert.ok(Math.abs(hand.y - spots[i].y) < 1.5, `line ${i + 1} is at ${spots[i].y}, the hand at ${hand.y.toFixed(1)}`);
  }
});

test('on your turn the coach is quiet and listens', () => {
  const scene = lessons.flatMap(l => l.lesson.scenes).find(s => s.kind === 'quote')!, marks = narration(scene), cues = itemCues(scene, marks), end = marks.at(-1)!.end;
  const now = (t: number, turn: number | null) => act({ scene, cues, marks, t, clock: t, turn, spots: [], height: 56.25 }).coach;
  assert.equal(now(end / 2, null).listening, 0);
  assert.equal(now(end + 2, 0.5).listening, 1);
  assert.ok(now(end + 2, 0.5).voice < 0.05, 'the mouth is closed');
});

test('there is a place for everybody in every kind of scene', () => {
  for (const kind of ['title', 'points', 'flow', 'compare', 'quote', 'code', 'recap'] as const) for (const height of [56.25, 125]) {
    const p = places(kind, height);
    assert.equal(!!p.guest, kind === 'title', 'a colleague opens the lesson and then leaves the stage to the words');
    assert.ok(p.coach.size > 0.5);
  }
});

test('every picture an agent may ask for has been drawn', () => assert.deepEqual(Object.keys(ART).sort(), [...PICTURES].sort()));

test('the agent chooses the pictures, and the words choose when it did not', () => {
  const scene: Scene = { kind: 'compare', heading: 'x', items: ['Search the documents', 'Nothing here to draw'], right: ['Fix the bug'], labels: ['a', 'b'], say: 'x' };
  assert.deepEqual([0, 1, 2].map(i => pictureFor(scene, i)), ['search', null, 'bug']);
  assert.deepEqual([0, 1, 2].map(i => pictureFor({ ...scene, pictures: ['coin', '', 'a unicorn'] }, i)), ['coin', null, 'bug'], 'an unknown name is ignored');
});

test('the starter lessons are illustrated almost everywhere', () => {
  const items = lessons.flatMap(l => l.lesson.scenes.flatMap(s => [...s.items, ...s.right].map((_, i) => pictureFor(s, i))));
  assert.ok(items.filter(Boolean).length / items.length > 0.9, `${items.filter(Boolean).length} of ${items.length} lines have a picture`);
});

test('every lesson keeps its colleague, and neighbours get different ones', () => {
  const cast = lessons.map(l => personFor(l.lesson.title));
  assert.ok(new Set(cast).size >= 6);
  for (const [i, p] of cast.entries()) { assert.equal(p, personFor(lessons[i].lesson.title)); if (i) assert.notEqual(p, cast[i - 1], `${lessons[i].id} has the same colleague as the lesson before it: try another number in people.ts`); }
});

test('agents are always asked for pictures, and lessons from before the characters still work', () => {
  const schema = agentSchema(LessonSchema) as { properties: { scenes: { items: { required: string[] } } } };
  assert.ok(schema.properties.scenes.items.required.includes('pictures'), 'strict JSON modes need every field in "required"');
  const { scenes, ...rest } = lessons[0].lesson, old = { ...rest, scenes: scenes.map(({ pictures: _, ...s }) => s) };
  assert.deepEqual(LessonSchema.parse(old).scenes[0].pictures, []);
});

test('an item lights up with the first word that means it, not only with its exact form', () => {
  const scene: Scene = { kind: 'flow', heading: 'Build the update', say: '', items: ['Done', 'Blocked'], right: [], labels: [] };
  const marks: Mark[] = [{ text: 'Say what is done.', start: 0, end: 2 }, { text: 'Then name the blocker.', start: 2, end: 4 }, { text: 'If nothing is blocked, say so.', start: 4, end: 6 }];
  const [, blocked] = itemCues(scene, marks).items;
  assert.ok(blocked > 2 && blocked < 4, `it lit up at second ${blocked}`);
});
