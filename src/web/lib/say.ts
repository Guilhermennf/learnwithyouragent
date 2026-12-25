// The model voice. Uses the natural voice when the server has one, and the browser's own voice otherwise.
import type { Mark } from '../../shared/cues.ts';
import { sentences } from '../../shared/text.ts';
import { api, wait } from './api.ts';

type Spoken = { url: string | null; marks: Mark[] };
export type Playing = { done: Promise<void>; stop: () => void };
type How = { rate?: number; from?: number; onTime?: (seconds: number) => void; onStart?: () => void };
/** A slow computer may need a while to speak a new line. After this the browser's own voice takes over. */
const PATIENCE = 9000;

const known = new Map<string, Promise<Spoken>>();
let voiceKey = '';
/** Forget cached lines when the learner picks another voice. */
export const setVoiceKey = (key: string) => { if (key !== voiceKey) { voiceKey = key; known.clear(); } };
export const lineAudio = (text: string) => {
  if (!known.has(text)) known.set(text, api<Spoken>('/voice/speak', { json: { text } }).catch(() => { known.delete(text); return { url: null, marks: [] }; }));
  return known.get(text)!;
};
export const prepare = (texts: string[]) => void api('/voice/prepare', { json: { texts: texts.slice(0, 40) } }).catch(() => {});

/** Rough timing for voices that do not report any. */
export function guessMarks(text: string): Mark[] {
  let at = 0;
  return sentences(text).map(s => { const start = at; at += s.length / 14.5 + 0.35; return { text: s, start, end: at - 0.25 }; });
}

// One shared player: phones only allow sound from an element that was first used during a tap.
const player = new Audio();
player.preload = 'auto';
let unlocked = false;
addEventListener('pointerdown', () => {
  if (unlocked) return;
  unlocked = true;
  const wav = new Uint8Array(46); // an empty sound
  wav.set([82, 73, 70, 70, 38, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 2, 0, 0, 0]);
  if (player.src) return;
  player.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  void player.play().catch(() => {});
}, { once: true });

let stopCurrent = () => {};
export const stopSaying = () => stopCurrent();

function bestVoice(lang: string) {
  const base = lang.slice(0, 2).toLowerCase(), all = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(base));
  const rank = (v: SpeechSynthesisVoice) => (/natural|premium|enhanced|siri/i.test(v.name) ? 8 : 0) + (/^google/i.test(v.name) ? 4 : 0) + (/samantha|aria|jenny|guy/i.test(v.name) ? 2 : 0) + (v.lang.toLowerCase().replace('_', '-') === lang.toLowerCase() ? 1 : 0);
  return all.sort((a, b) => rank(b) - rank(a))[0];
}

/** Plays any audio address through the shared player. `onTime` gets seconds. */
export function playUrl(url: string, o: How = {}): Playing {
  stopCurrent();
  let frame = 0, end = () => {};
  const done = new Promise<void>(resolve => { end = resolve; });
  const finish = () => { cancelAnimationFrame(frame); player.onended = player.onerror = null; if (stopCurrent === stop) stopCurrent = () => {}; end(); };
  const stop = () => { player.pause(); finish(); };
  stopCurrent = stop;
  player.src = url;
  player.preservesPitch = true;
  player.defaultPlaybackRate = player.playbackRate = o.rate ?? 1;
  if (o.from) player.currentTime = o.from;
  player.onended = finish; player.onerror = finish;
  const tick = () => { o.onTime?.(player.currentTime); frame = requestAnimationFrame(tick); };
  player.play().then(() => { o.onStart?.(); if (o.onTime) tick(); }, finish);
  return { done, stop };
}

export function say(text: string, o: How & { lang: string; patience?: number }): Playing {
  stopCurrent();
  let inner: Playing | null = null, stopped = false, end = () => {};
  const done = new Promise<void>(resolve => { end = resolve; });
  const stop = () => { stopped = true; inner?.stop(); if (stopCurrent === stop) stopCurrent = () => {}; end(); };
  stopCurrent = stop;
  void Promise.race([lineAudio(text), wait(o.patience ?? PATIENCE).then(() => ({ url: null }))]).then(async ({ url }) => {
    if (stopped) return;
    stopCurrent = () => {}; // the player begins by stopping whatever is on, and that must not be this same line
    inner = url ? playUrl(url, o) : browserVoice(text, o);
    stopCurrent = stop;
    await inner.done;
    if (stopCurrent === stop) stopCurrent = () => {};
    end();
  });
  return { done, stop };
}

function browserVoice(text: string, o: How & { lang: string }): Playing {
  if (!('speechSynthesis' in window)) return { done: Promise.resolve(), stop: () => {} };
  const marks = guessMarks(text), rate = o.rate ?? 1;
  let frame = 0, stopped = false, end = () => {}, first = true;
  const done = new Promise<void>(resolve => { end = resolve; });
  speechSynthesis.cancel();
  // Sentence by sentence, because some browsers cut long texts after 15 seconds.
  const next = (i: number) => {
    cancelAnimationFrame(frame);
    if (stopped || i >= marks.length) return end();
    const m = marks[i], u = new SpeechSynthesisUtterance(m.text), voice = bestVoice(o.lang);
    if (voice) u.voice = voice;
    u.lang = o.lang; u.rate = rate;
    let began = 0;
    const tick = () => { o.onTime?.(Math.min(m.end, m.start + (performance.now() - began) / 1000 * rate)); frame = requestAnimationFrame(tick); };
    u.onstart = () => { began = performance.now(); if (first) { first = false; o.onStart?.(); } if (o.onTime) tick(); };
    u.onend = u.onerror = () => next(i + 1);
    speechSynthesis.speak(u);
  };
  next(Math.max(0, marks.findIndex(m => m.end > (o.from ?? 0))));
  return { done, stop: () => { stopped = true; cancelAnimationFrame(frame); speechSynthesis.cancel(); end(); } };
}
