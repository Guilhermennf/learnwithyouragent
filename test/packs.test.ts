import './home.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { paths } from '../src/server/paths.ts';
import { loadPacks } from '../src/server/packs.ts';
import { voiceKey } from '../src/shared/hash.ts';
import { makeGap } from '../src/shared/text.ts';

const packs = loadPacks();
test('there is at least one pack', () => assert.ok(packs.length));

for (const pack of packs) {
  test(`${pack.id}: lessons follow the rules the app relies on`, () => {
    assert.equal(new Set(pack.topics.map(t => t.id)).size, pack.topics.length, 'topic ids are unique');
    for (const { id, lesson } of pack.topics) {
      if (!lesson) continue;
      assert.deepEqual([lesson.scenes[0].kind, lesson.scenes.at(-1)!.kind], ['title', 'recap'], id);
      for (const s of lesson.scenes) {
        if (s.kind === 'compare') assert.ok(s.labels.length === 2 && s.items.length === s.right.length, `${id}: "${s.heading}" needs two titled columns of the same length`);
        else assert.equal(s.right.length, 0, `${id}: only compare scenes have a right column`);
      }
      for (const p of lesson.phrases) {
        assert.equal(p.gap, makeGap(p.text, p.gap), `${id}: the gap must come from "${p.text}"`);
        assert.ok(p.text.split(' ').length <= 20, `${id}: "${p.text}" is too long to say in one breath`);
      }
    }
  });

  const index = join(paths.packs, pack.id, 'audio', 'marks.json');
  test(`${pack.id}: every line is recorded`, { skip: !existsSync(index) && 'this pack has no audio' }, async () => {
    const marks = JSON.parse(readFileSync(index, 'utf8')) as Record<string, { text: string; start: number; end: number }[]>;
    const lines = pack.topics.flatMap(t => t.lesson ? [...t.lesson.scenes.map(s => s.say), ...t.lesson.phrases.map(p => p.text), t.lesson.roleplay.opening] : []);
    for (const line of lines) {
      const key = await voiceKey(line, pack.voice);
      assert.ok(marks[key]?.length, `No timing for "${line.slice(0, 60)}". Run npm run pack -- ${pack.id} --audio`);
      assert.ok(statSync(join(paths.packs, pack.id, 'audio', `${key}.mp3`)).size > 1000);
      assert.ok(marks[key].every((m, i) => m.end > m.start && m.start >= (marks[key][i - 1]?.end ?? 0)), 'sentences follow each other');
    }
    assert.equal(Object.keys(marks).length, new Set(lines).size, 'no recordings of lines that are gone');
  });
}
