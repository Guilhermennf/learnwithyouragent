import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FILM, TEXT, VOICES } from '../demo/script.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));

test('film: every part has a name, and whoever speaks has a voice', () => {
  assert.equal(new Set(FILM.map(l => l.id)).size, FILM.length);
  for (const l of FILM) assert.ok(l.who ? VOICES[l.who] && l.say?.length : l.quiet, l.id);
});

test('film: it stays short', () => {
  const seconds = FILM.reduce((n, l) => n + l.wait + (l.quiet ?? 0) + (l.rest ?? 0) + (l.say ?? []).reduce<number>((m, x) => m + (typeof x === 'number' ? x : x.split(' ').length / 2.4), 0), 0);
  assert.ok(seconds > 15 && seconds < 25, `${seconds.toFixed(1)} s`);
});

test('film: every language has every line, with its colours closed', () => {
  for (const [language, lines] of Object.entries(TEXT)) {
    assert.deepEqual(Object.keys(lines), Object.keys(TEXT.en), language);
    for (const [id, text] of Object.entries(lines)) for (const line of [text].flat()) {
      assert.ok(line.trim(), `${language} ${id}`);
      for (const mark of ['*', '_']) assert.equal(line.split(mark).length % 2, 1, `${language} ${id}: ${line}`);
    }
  }
});

test('the website has its films, and they play on every phone', () => {
  const films = read('src/web/local/Welcome.tsx').toString().match(/FILMS = \[([^\]]+)\]/)![1].match(/\w+/g)!;
  assert.deepEqual(films.sort(), Object.keys(TEXT).sort());
  for (const language of films) {
    assert.ok(read(`site/demo.${language}.jpg`).length > 10_000);
    const film = read(`site/demo.${language}.mp4`), at = (box: string) => film.indexOf(box, 0, 'latin1');
    assert.ok(at('moov') < at('mdat'), 'it starts before it is loaded');
    assert.equal(film.toString('latin1', at('colr') + 4, at('colr') + 8), 'nclx', 'an iPhone refuses a colour profile inside of a video');
    assert.ok(film[at('avcC') + 7] <= 42, 'H.264 level 4.2 or lower');
    assert.ok(film.length < 4_000_000, 'small enough for a phone connection');
  }
});
