import { fork, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { HintError } from '../core/jobs.ts';
import type { Mark } from '../shared/cues.ts';
import { later, t } from '../shared/i18n.ts';
import { voiceKey } from '../shared/hash.ts';
import type { VoiceStatus } from '../shared/schema.ts';
import { findNpm } from './bin.ts';
import { paths } from './paths.ts';

export type Spoken = { key: string; file: string; marks: Mark[] };

const IDLE = 5 * 60_000;
const PACKAGES = ['kokoro-js@1.2.1', '@huggingface/transformers@3.8.1'];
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
  let install: { step: string; part: number; abort: AbortController } | null = null, problem: VoiceStatus['problem'];
  const status = (): VoiceStatus => ({ ...installed(), loading: engine.busy(), ...(install && { install: { step: t(install.step), part: install.part } }), ...(problem && { problem }) });

  /** The learner can close the page meanwhile. The computer goes on, and every page that asks sees how far it is. */
  const start = () => {
    if (install || installed().speech) return;
    const mine = install = { step: STEPS[0], part: 0, abort: new AbortController() };
    problem = undefined;
    installVoice((step, part) => { mine.step = step; mine.part = part; }, mine.abort.signal)
      .catch((e: HintError) => { if (!mine.abort.signal.aborted) problem = { message: e.message, hint: e.hint }; })
      .finally(() => { if (install === mine) install = null; });
  };
  const cancel = () => { install?.abort.abort(); install = null; };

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
    const key = await voiceKey(text, voice), have = cached(key);
    if (have) return have;
    if (!installed().speech) return cached(await voiceKey(text, fallback));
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
  return { status, speak, transcribe, addPackAudio, byKey, install: start, cancel, stop: () => { cancel(); engine.stop(); } };
}
export type VoiceEngine = ReturnType<typeof voiceEngine>;

/** These go through t() where they are shown. */
const STEPS = [later('Getting the speech engine'), later('Getting the voice'), later('Getting the transcriber')];
/** What the finished install takes on the disk. The bar needs it, and a few percent more or less do no harm. */
const WHOLE = 597e6;
const sizeOf = async (dir: string) => {
  let bytes = 0;
  for (const f of await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])) if (f.isFile()) bytes += (await stat(join(f.parentPath, f.name)).catch(() => null))?.size ?? 0;
  return bytes;
};

/** The app that people download has npm in one file next to its Node.js. As 1,500 small files it would make unpacking the app slow. */
function unpackNpm() {
  const packed = join(dirname(process.execPath), 'npm.zip');
  if (!existsSync(packed)) return null;
  const folder = mkdtempSync(join(tmpdir(), 'learnwithyouragent-npm-'));
  for (const [name, data] of Object.entries(unzipSync(readFileSync(packed)))) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  return folder;
}

/** A separate, optional install, so the app itself stays small. It starts with a button in Settings, or with `learnwithyouragent voice`. */
export async function installVoice(report: (step: string, part: number) => void, signal?: AbortSignal) {
  mkdirSync(paths.voice, { recursive: true });
  writeFileSync(join(paths.voice, 'package.json'), JSON.stringify({ name: 'learnwithyouragent-voice', private: true }, null, 2));
  let step = STEPS[0], part = 0, busy = true;
  // Neither npm nor the model loader says how far it is, but both write to this folder while they download.
  const watch = async () => { while (busy) { part = Math.max(part, Math.min(0.99, await sizeOf(paths.voice) / WHOLE)); if (busy) report(step, part); await sleep(1000, undefined, { ref: false }); } };
  void watch();
  const unpacked = unpackNpm(), npm = unpacked ? { file: process.execPath, prefix: [join(unpacked, 'bin', 'npm-cli.js')] } : findNpm();
  const models = worker('download'), next = (name: string) => { signal?.throwIfAborted(); report(step = name, part); };
  signal?.addEventListener('abort', models.stop, { once: true });
  try {
    if (!npm) throw new HintError(t('npm was not found. It normally comes with Node.js.'), t('Install Node.js again from nodejs.org, then try again.'));
    report(step, part);
    await new Promise<void>((ok, fail) => {
      let said = '';
      // The packages run `node` themselves, so it must be on the PATH. And one of them would add 400 MB for NVIDIA cards on Linux, which these models do not use.
      const env = { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip' };
      const child = spawn(npm.file, [...npm.prefix, 'install', '--no-audit', '--no-fund', '--loglevel=error', ...PACKAGES], { cwd: paths.voice, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, signal });
      child.stderr.on('data', d => { said = (said + d).slice(-4000); });
      child.on('error', fail).on('close', code => (code === 0 ? ok() : fail(new Error(said.match(/npm error (?!code |errno |syscall |path |command |dest |A complete log)(.+)/)?.[1] ?? `npm stopped with code ${code}.`))));
    });
    next(STEPS[1]);
    await models.ask({ type: 'speak', text: 'Your natural voice is ready.', voice: 'af_heart' }).done;
    next(STEPS[2]);
    await models.ask({ type: 'transcribe', pcm: new Float32Array(16_000), english: true }).done;
    writeFileSync(readyFile, JSON.stringify({ speech: true, transcribe: true }));
  } catch (e) {
    if (signal?.aborted || e instanceof HintError) throw e;
    const said = (e as Error).message, again = t('Try again. It continues from what is already there.');
    throw new HintError(t('The install stopped: {problem}', { problem: said.slice(0, 300) }), /ENOSPC|no space/i.test(said) ? t('Your disk is full. This needs about 600 MB.') : /ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|network|fetch|request|socket/i.test(said) ? `${t('Check your internet connection.')} ${again}` : again);
  } finally {
    busy = false;
    models.stop();
    if (unpacked) rmSync(unpacked, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
