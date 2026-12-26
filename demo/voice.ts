// The sound of a film: every line in the app's own voice, or in yours from demo/voice, on one long tape.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from '../src/server/paths.ts';
import { VOICES, type Language, type Line, type Who } from './script.ts';

export const RATE = 24_000, FPS = 30;
export type Word = { text: string; start: number; end: number };
/** `loud` has one number from 0 to 1 for every picture of the line. */
export type Said = { id: string; who?: Who; text: string; start: number; end: number; words: Word[]; loud: number[] };
export type Track = { lines: Said[]; seconds: number };
export type Sound = { at: number; kind: keyof typeof EFFECTS };

/** 16-bit mono, at the rate of the app's voice. */
function readWav(file: string) {
  const b = readFileSync(file), at = b.indexOf('data', 12, 'latin1') + 8;
  if (b.readUInt32LE(24) !== RATE || b.readUInt16LE(22) !== 1 || b.readUInt16LE(34) !== 16) throw new Error(`${file} must be a mono WAV file with 16 bits and ${RATE} Hz. This makes one: ffmpeg -i in.m4a -ac 1 -ar ${RATE} -c:a pcm_s16le ${file}`);
  return Float32Array.from({ length: Math.floor((b.length - at) / 2) }, (_, i) => b.readInt16LE(at + i * 2) / 32768);
}
export function wav(sound: Float32Array) {
  const b = Buffer.alloc(44 + sound.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + sound.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(sound.length * 2, 40);
  sound.forEach((x, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return b;
}
const strength = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / Math.max(1, x.length));
/** Without the silence at both ends, and as loud as every other line. */
function tidy(sound: Float32Array) {
  const heard = (x: number) => Math.abs(x) > 0.012, part = sound.slice(Math.max(0, sound.findIndex(heard) - RATE * 0.02), sound.findLastIndex(heard) + RATE * 0.05);
  const gain = Math.min(0.13 / strength(part.filter(x => Math.abs(x) > 0.02)), 0.9 / part.reduce((n, x) => Math.max(n, Math.abs(x)), 0));
  return part.map(x => x * gain);
}

export async function record(script: Line[], language: Language): Promise<{ track: Track; tape: Float32Array }> {
  const cache = join(tmpdir(), 'learnwithyouragent-demo');
  mkdirSync(cache, { recursive: true });
  const worker = fork(fileURLToPath(new URL('../src/server/voice-worker.ts', import.meta.url)), [paths.voice, 'offline'], { serialization: 'advanced', execArgv: ['--disable-warning=ExperimentalWarning'] });
  let asked = 0;
  const speak = async (text: string, voice: string) => {
    const file = join(cache, `${createHash('sha256').update(`${voice} ${text}`).digest('hex').slice(0, 20)}.wav`), id = ++asked;
    if (!existsSync(file)) writeFileSync(file, await new Promise<Buffer>((resolve, reject) => {
      const answer = (m: { id: number; error?: string; result?: { wav: Buffer } }) => { if (m.id !== id) return; worker.off('message', answer); if (m.result) resolve(m.result.wav); else reject(new Error(m.error)); };
      worker.on('message', answer); worker.send({ id, type: 'speak', text, voice });
    }));
    return tidy(readWav(file));
  };
  const own = (id: string) => [`voice/${language}/${id}.wav`, `voice/${id}.wav`].map(f => fileURLToPath(new URL(f, import.meta.url))).find(f => existsSync(f));

  const pieces: Piece[] = [], lines: Said[] = [];
  let end = 0;
  for (const { id, who, wait, say = [], quiet = 0, rest = 0 } of script) {
    const start = end + wait, words: Word[] = [], mine: Piece[] = [], recording = own(id), text = say.filter(x => typeof x === 'string').join(' ');
    let at = start;
    /** Longer words take longer, and a comma or a full stop needs a moment. */
    const add = (part: string, sound: Float32Array) => {
      const long = part.split(' ').map(w => w.length + (/[.,?:]$/.test(w) ? 3 : 1)), all = long.reduce((a, b) => a + b, 0), seconds = sound.length / RATE;
      let from = at; if (part) part.split(' ').forEach((w, i) => { const to = from + long[i] / all * seconds; words.push({ text: w, start: from, end: to }); from = to; });
      mine.push({ at, sound, volume: 1 }); at += seconds;
    };
    if (recording) add(text, tidy(readWav(recording)));
    else for (const part of say) { if (typeof part === 'number') at += part; else add(part, await speak(part, VOICES[who!])); }
    at = Math.max(at + (quiet && recording ? 0.25 : 0), start + quiet);
    const heard = mix(mine.map(p => ({ ...p, at: p.at - start })), at - start), step = RATE / FPS;
    lines.push({ id, who, text, start, end: at, words, loud: Array.from({ length: Math.ceil(heard.length / step) }, (_, i) => Math.min(1, strength(heard.slice(i * step, (i + 1) * step)) / 0.22)) });
    pieces.push(...mine); end = at + rest;
  }
  worker.disconnect();
  return { track: { lines, seconds: end }, tape: mix(pieces, end) };
}

type Piece = { at: number; sound: Float32Array; volume: number };
export function mix(pieces: Piece[], seconds: number) {
  const tape = new Float32Array(Math.ceil(seconds * RATE));
  for (const { at, sound, volume } of pieces) { const from = Math.round(at * RATE); for (let i = 0; i < sound.length && from + i < tape.length; i++) tape[from + i] += sound[i] * volume; }
  return tape;
}

/* Quiet sounds for what moves on screen. They are calculated, so nobody's recording is needed. */
const make = (seconds: number, wave: (t: number, i: number) => number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => wave(i / RATE, i) * Math.min(1, i / (RATE * 0.002)));
const noise = (i: number) => { const x = Math.sin(i * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }, tone = (hertz: number, t: number) => Math.sin(2 * Math.PI * hertz * t);
export const EFFECTS = {
  key: make(0.03, (t, i) => (noise(i) * 0.4 + tone(1900, t) * 0.25) * Math.exp(-t * 260) * 0.07),
  tap: make(0.12, (t, i) => (tone(170 - 260 * t, t) + noise(i) * 0.25 * Math.exp(-t * 300)) * Math.exp(-t * 42) * 0.16),
  pop: make(0.12, t => tone(380 + 1900 * t, t) * Math.exp(-t * 38) * 0.09),
  slide: make(0.34, (t, i) => (noise(i) + noise(i + 1) + noise(i + 2) + noise(i + 3)) / 4 * Math.sin(Math.PI * t / 0.34) ** 2 * 0.035),
  tick: make(0.05, (t, i) => (tone(2300, t) * 0.5 + noise(i) * 0.3) * Math.exp(-t * 190) * 0.1),
  thud: make(0.42, t => (tone(120 - 90 * t, t) * 0.7 + tone(240 - 160 * t, t) * 0.3) * Math.exp(-t * 12) * 0.2),
  chime: make(1.4, t => (tone(659.26, t) * Math.exp(-t * 4) + (t > 0.11 ? tone(987.77, t - 0.11) * Math.exp(-(t - 0.11) * 3.4) : 0)) * 0.06),
};
