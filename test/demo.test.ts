import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captionFile, phrases } from '../demo/captions.ts';
import { POSTER, TALL, VOICES, WIDE } from '../demo/script.ts';
import type { Track } from '../demo/voice.ts';

/** A film where every word takes a third of a second. */
const spoken = (script: typeof WIDE): Track => {
  let at = 0;
  const lines = script.map(({ id, who, wait, say }) => {
    const start = at += wait, words = say.filter(x => typeof x === 'string').join(' ').split(' ').map(text => ({ text, start: at, end: at += 1 / 3 }));
    return { id, who, text: words.map(w => w.text).join(' '), start, end: at, words, loud: [] };
  });
  return { lines, seconds: at };
};

test('demo: every line of the script has a name and a voice', () => {
  for (const script of [WIDE, TALL]) {
    assert.equal(new Set(script.map(l => l.id)).size, script.length);
    for (const l of script) assert.ok(VOICES[l.who] && l.say.length, l.id);
  }
  assert.ok(WIDE.some(l => l.id === POSTER.id));
});

test('demo: captions are short, in order, and lose no word', () => {
  for (const [script, longest] of [[WIDE, 48], [TALL, 34]] as const) {
    const track = spoken(script), list = phrases(track, longest);
    for (const p of list) assert.ok(p.text.length <= longest && p.end > p.start, p.text);
    for (const [i, p] of list.slice(1).entries()) assert.ok(p.start >= list[i].start, p.text);
    assert.equal(list.map(p => p.text).join(' '), track.lines.map(l => l.text).join(' '));
  }
});

test('demo: the caption file is valid WebVTT', () => {
  const file = captionFile(spoken(TALL)).split('\n');
  assert.equal(file[0], 'WEBVTT');
  assert.ok(file.filter(x => x.includes('-->')).every(x => /^\d\d:\d\d\.\d{3} --> \d\d:\d\d\.\d{3}$/.test(x)));
});
