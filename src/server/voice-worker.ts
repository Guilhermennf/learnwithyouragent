// Runs speech models in a separate process, so the app stays responsive and memory is freed when idle.
// The models live in the learner's own folder and are installed with a button in Settings.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Mark } from '../shared/cues.ts';

type Ask = { id: number; type: 'speak'; text: string; voice: string } | { id: number; type: 'transcribe'; pcm: Float32Array; english: boolean };

const [, , dir, mode] = process.argv;
const require = createRequire(join(dir, 'package.json'));
const RATE = 24_000, GAP = 0.22;

/** Loaded on first use, so a broken install reaches the learner as a message instead of a crash. */
let library: any;
const transformers = () => {
  if (!library) {
    library = require('@huggingface/transformers');
    library.env.cacheDir = join(dir, 'models');
    library.env.allowRemoteModels = mode === 'download'; // never downloads anything while the app is running
  }
  return library;
};
let tts: Promise<any> | null = null;
const asr = new Map<string, Promise<any>>();

const speech = () => { transformers(); return tts ??= require('kokoro-js').KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' }) as Promise<any>; };
const recognizer = (english: boolean) => {
  const model = `onnx-community/whisper-base${english ? '.en' : ''}`;
  if (!asr.has(model)) asr.set(model, transformers().pipeline('automatic-speech-recognition', model, { dtype: 'q8', device: 'cpu' }));
  return asr.get(model)!;
};

function wav(parts: Float32Array[], total: number) {
  const buf = Buffer.alloc(44 + total * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
  let at = 44;
  for (const part of parts) for (const x of part) { buf.writeInt16LE(Math.max(-1, Math.min(1, x)) * 32767 | 0, at); at += 2; }
  return buf;
}

/** One sentence at a time: the model has a length limit, and this gives exact caption timing. */
async function speak(text: string, voice: string) {
  const engine = await speech(), parts: Float32Array[] = [], marks: Mark[] = [];
  let total = 0;
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    const sentence = segment.trim();
    if (!sentence) continue;
    if (parts.length) { const pause = new Float32Array(Math.round(GAP * RATE)); parts.push(pause); total += pause.length; }
    const { audio } = await engine.generate(sentence, { voice }) as { audio: Float32Array };
    marks.push({ text: sentence, start: total / RATE, end: (total + audio.length) / RATE });
    parts.push(audio); total += audio.length;
  }
  return { wav: wav(parts, total), marks };
}

process.on('message', async (ask: Ask) => {
  try {
    const result = ask.type === 'speak' ? await speak(ask.text, ask.voice)
      : { text: String((await (await recognizer(ask.english))(ask.pcm, ask.pcm.length > 16_000 * 29 ? { chunk_length_s: 30, stride_length_s: 5 } : {})).text).trim() };
    process.send!({ id: ask.id, result });
  } catch (e) { process.send!({ id: ask.id, error: (e as Error).message }); }
});
process.on('disconnect', () => process.exit());
