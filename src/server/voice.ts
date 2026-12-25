import { fork, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Mark } from '../shared/cues.ts';
import type { VoiceStatus } from '../shared/schema.ts';
import { paths } from './paths.ts';

export type Spoken = { key: string; file: string; marks: Mark[] };
export const VOICES = [
  { id: 'af_heart', label: 'Heart (US, woman)' }, { id: 'am_michael', label: 'Michael (US, man)' },
  { id: 'bf_emma', label: 'Emma (UK, woman)' }, { id: 'bm_george', label: 'George (UK, man)' },
];
export const voiceKey = (text: string, voice: string) => createHash('sha1').update(`${voice}\n${text.trim()}`).digest('hex').slice(0, 24);

const IDLE = 5 * 60_000;
const readyFile = join(paths.voice, 'ready.json');
const workerFile = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './voice-worker.ts' : './voice-worker.js', import.meta.url));

type Task = { payload: object; urgent: boolean; resolve: (v: any) => void; reject: (e: Error) => void };

function worker(mode: 'offline' | 'download') {
  let child: ChildProcess | null = null, idle: NodeJS.Timeout | undefined, nextId = 1, busy = false;
  const queue: Task[] = [], open = new Map<number, Task>();
  const stop = () => { child?.disconnect(); child = null; };
  const pump = () => {
    if (busy) return;
    clearTimeout(idle);
    const at = Math.max(0, queue.findIndex(t => t.urgent)), task = queue.splice(at, 1)[0];
    if (!task) { idle = setTimeout(stop, IDLE); idle.unref(); return; }
    busy = true;
    if (!child) {
      child = fork(workerFile, [paths.voice, mode], { serialization: 'advanced', execArgv: ['--disable-warning=ExperimentalWarning'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      child.on('message', (m: { id: number; result?: unknown; error?: string }) => {
        const t = open.get(m.id); open.delete(m.id); busy = false;
        if (t) m.error ? t.reject(new Error(m.error)) : t.resolve(m.result);
        pump();
      });
      child.on('exit', () => { child = null; busy = false; for (const t of open.values()) t.reject(new Error('The voice engine stopped.')); open.clear(); if (queue.length) pump(); });
    }
    const id = nextId++;
    open.set(id, task);
    child.send({ id, ...task.payload });
  };
  /** `hurry` moves a line that was only being prepared to the front, because somebody pressed play. */
  const ask = <T>(payload: object, urgent = true) => {
    let task!: Task;
    const done = new Promise<T>((resolve, reject) => { queue.push(task = { payload, urgent, resolve, reject }); pump(); });
    return { done, hurry: () => { task.urgent = true; } };
  };
  return { ask, stop, busy: () => busy || queue.length > 0 };
}

export function voiceEngine() {
  const engine = worker('offline'), making = new Map<string, { done: Promise<Spoken>; hurry: () => void }>();
  const installed = (): { speech: boolean; transcribe: boolean } => { try { return JSON.parse(readFileSync(readyFile, 'utf8')); } catch { return { speech: false, transcribe: false }; } };
  const status = (): VoiceStatus => ({ ...installed(), loading: engine.busy() });

  // Starter lessons ship with audio, so they sound natural before anything is installed.
  const packAudio = new Map<string, Spoken>();
  const addPackAudio = (packId: string) => {
    const dir = join(paths.packs, packId, 'audio'), index = join(dir, 'marks.json');
    if (!existsSync(index)) return;
    for (const [key, marks] of Object.entries<Mark[]>(JSON.parse(readFileSync(index, 'utf8')))) packAudio.set(key, { key, file: join(dir, `${key}.mp3`), marks });
  };

  const cached = (key: string): Spoken | null => {
    const file = join(paths.voiceCache, `${key}.wav`), marks = join(paths.voiceCache, `${key}.json`);
    return existsSync(file) && existsSync(marks) ? { key, file, marks: JSON.parse(readFileSync(marks, 'utf8')) } : packAudio.get(key) ?? null;
  };

  const speak = async (text: string, voice: string, fallback: string, urgent = true): Promise<Spoken | null> => {
    const key = voiceKey(text, voice), have = cached(key);
    if (have) return have;
    if (!installed().speech) return cached(voiceKey(text, fallback));
    if (!making.has(key)) {
      const { done, hurry } = engine.ask<{ wav: Uint8Array; marks: Mark[] }>({ type: 'speak', text: text.trim(), voice }, urgent);
      making.set(key, { hurry, done: done.then(r => {
        writeFileSync(join(paths.voiceCache, `${key}.wav`), r.wav);
        writeFileSync(join(paths.voiceCache, `${key}.json`), JSON.stringify(r.marks));
        return cached(key)!;
      }).finally(() => making.delete(key)) });
    }
    const line = making.get(key)!;
    if (urgent) line.hurry();
    return line.done;
  };
  const transcribe = (pcm: Float32Array, english: boolean) => engine.ask<{ text: string }>({ type: 'transcribe', pcm, english }).done;
  const byKey = (key: string) => /^[0-9a-f]{24}$/.test(key) ? cached(key) : null;
  return { status, speak, transcribe, addPackAudio, byKey, stop: engine.stop };
}
export type VoiceEngine = ReturnType<typeof voiceEngine>;

/** `npm run voice`: a separate, optional install so the app itself stays small. */
export async function installVoice(log: (line: string) => void) {
  mkdirSync(paths.voice, { recursive: true });
  writeFileSync(join(paths.voice, 'package.json'), JSON.stringify({ name: 'learnwithyouragent-voice', private: true }, null, 2));
  log('1/3  Installing the speech packages (about 450 MB)...');
  const npm = [process.env.npm_execpath, join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    .find(p => p?.endsWith('.js') && /npm-cli\.js$/.test(p) && existsSync(p));
  if (!npm) throw new Error(`npm was not found. Run this yourself, then try again:\n  npm install --prefix "${paths.voice}" kokoro-js@1.2.1 @huggingface/transformers@3.8.1`);
  await new Promise<void>((ok, fail) => {
    spawn(process.execPath, [npm, 'install', '--no-audit', '--no-fund', '--loglevel=error', 'kokoro-js@1.2.1', '@huggingface/transformers@3.8.1'], { cwd: paths.voice, stdio: 'inherit' })
      .on('error', fail).on('close', code => code === 0 ? ok() : fail(new Error(`npm stopped with code ${code}.`)));
  });
  const setup = worker('download');
  log('2/3  Downloading the voice (about 90 MB from Hugging Face)...');
  await setup.ask({ type: 'speak', text: 'Your natural voice is ready.', voice: 'af_heart' });
  log('3/3  Downloading the transcriber (about 80 MB from Hugging Face)...');
  await setup.ask({ type: 'transcribe', pcm: new Float32Array(16_000), english: true });
  setup.stop();
  writeFileSync(readyFile, JSON.stringify({ speech: true, transcribe: true }));
  log('Done. Restart the app to use it.');
}
