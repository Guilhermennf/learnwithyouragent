import assert from 'node:assert/strict';
import { test } from 'node:test';

// Just enough of a browser: a sound that "plays" for 60 ms.
const LENGTH = 60;
let playing = 0;
class FakeAudio {
  src = ''; currentTime = 0; playbackRate = 1; defaultPlaybackRate = 1; preservesPitch = true; preload = '';
  onended: (() => void) | null = null; onerror: (() => void) | null = null;
  #timer: NodeJS.Timeout | undefined;
  play() { playing++; this.#timer = setTimeout(() => { playing--; this.onended?.(); }, LENGTH); return Promise.resolve(); }
  pause() { if (this.#timer) { clearTimeout(this.#timer); this.#timer = undefined; playing--; } }
}
Object.assign(globalThis, {
  Audio: FakeAudio, addEventListener: () => {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
  fetch: async () => new Response(JSON.stringify({ url: '/line.mp3', marks: [] }), { headers: { 'content-type': 'application/json' } }),
});
const { say, playUrl, stopSaying } = await import('../src/web/lib/say.ts');
const timed = async (work: () => Promise<unknown>) => { const t = performance.now(); await work(); return performance.now() - t; };

test('a line is only done when its sound has ended', async () => {
  let started = 0;
  assert.ok(await timed(() => say('One.', { lang: 'en-US', onStart: () => { started++; } }).done) >= LENGTH - 5);
  assert.equal(started, 1);
  assert.ok(await timed(() => playUrl('/clip.mp3').done) >= LENGTH - 5);
});

test('a new line stops the one before, and stopping ends the wait at once', async () => {
  const first = say('One.', { lang: 'en-US' });
  await new Promise(r => setTimeout(r, 20));
  const second = say('Two.', { lang: 'en-US' });
  assert.ok(await timed(() => first.done) < 10, 'the first one gives up right away');
  await second.done;
  assert.equal(playing, 0);
  const third = say('Three.', { lang: 'en-US' });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(playing, 1);
  stopSaying();
  assert.ok(await timed(() => third.done) < 10);
  assert.equal(playing, 0);
});
