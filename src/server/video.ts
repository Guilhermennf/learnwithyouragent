// A lesson as an MP4. The same component that plays lessons in the app draws every frame in a hidden browser,
// and ffmpeg joins the frames with the narration.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { turnSeconds } from '../shared/cues.ts';
import type { Lesson, Look } from '../shared/schema.ts';
import { findBin } from './bin.ts';
import { findBrowser, openPage, type Page } from './browser.ts';
import { HintError } from '../core/jobs.ts';
import { paths } from './paths.ts';
import type { Spoken } from './voice.ts';

const FPS = 30, SIZE = { width: 1920, height: 1080 };
/** Taking the pictures is the slow part, and one browser uses little more than one processor core for it. So a few browsers take turns. */
const PAINTERS = Math.max(1, Math.min(3, Math.floor(availableParallelism() / 2)));

const findFfmpeg = () => process.env.LEARNWITHYOURAGENT_FFMPEG ?? findBin('ffmpeg')?.file ?? null;
export function videoTools() {
  const missing = [findBrowser() ? '' : 'Chrome or Edge', findFfmpeg() ? '' : 'ffmpeg'].filter(Boolean);
  return { ready: !missing.length, missing };
}
/** Every look has its own file, so a new one never replaces a video you already have. */
export const videoFile = (topicId: string, look: Look) => (/^[\w-]{1,80}$/.test(topicId) ? join(paths.videos, `${topicId}${look === 'text' ? '' : `.${look}`}.mp4`) : null);
export const videoInfo = (topicId: string, look: Look) => { const f = videoFile(topicId, look); return f && existsSync(f) ? { version: Math.round(statSync(f).mtimeMs) } : null; };

type Options = { topicId: string; title: string; lesson: Lesson; look: Look; sound: (Spoken | null)[]; base: string; signal: AbortSignal; progress: (text: string) => void };

export async function renderVideo({ topicId, title, lesson, look, sound, base, signal, progress }: Options) {
  const ffmpeg = findFfmpeg(), file = videoFile(topicId, look), voices = sound.filter(s => s !== null);
  if (!ffmpeg || !findBrowser()) throw new HintError(`To make videos, install ${videoTools().missing.join(' and ')}.`, 'Then start the app again.');
  if (!file) throw new Error('This topic cannot be saved as a video.');
  if (voices.length < lesson.scenes.length) throw new HintError('This lesson has no natural voice yet.', 'Install the natural voice in Settings first. Then make the video.');

  // Every scene lasts as long as its narration, plus a breath. Quotes leave room to say the sentence out loud.
  const scenes = lesson.scenes.map((s, i) => {
    const talk = voices[i].marks.at(-1)?.end ?? 1, turn = turnSeconds(s), pause = turn || (i === lesson.scenes.length - 1 ? 1.6 : 0.45), frames = Math.ceil((talk + pause) * FPS);
    return { talk, turn, frames, seconds: frames / FPS };
  });
  const frames = scenes.flatMap((s, scene) => Array.from({ length: s.frames }, (_, f) => { const t = f / FPS, over = t >= s.talk; return { scene, t: over ? 1e4 : t, turn: over && s.turn ? Math.min(1, (t - s.talk) / s.turn) : null }; })), part = `${file}.part.mp4`;

  progress('Opening the lesson');
  // Without a graphics chip, 3D is drawn by the processor. Windows does that by itself, elsewhere the browser wants to be asked.
  const opened = await Promise.allSettled(Array.from({ length: PAINTERS }, () => openPage(`${base}/#/render/${encodeURIComponent(topicId)}/${look}`, { ...SIZE, args: look === '3d' && process.platform !== 'win32' ? ['--enable-unsafe-swiftshader'] : [] })));
  const pages = opened.flatMap(o => (o.status === 'fulfilled' ? [o.value] : []));
  if (!pages.length) throw (opened[0] as PromiseRejectedResult).reason;
  const encoder = spawn(ffmpeg, [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0', ...voices.flatMap(v => ['-i', v.file]),
    '-filter_complex', [
      '[0:v]scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p[v]',
      ...scenes.map((s, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,apad,atrim=0:${s.seconds.toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`),
      `${scenes.map((_, i) => `[a${i}]`).join('')}concat=n=${scenes.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]`,
    ].join(';'),
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '128k', '-metadata', `title=${title}`, '-movflags', '+faststart', part,
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let log = '', ended = false;
  encoder.stderr!.on('data', d => { log = (log + d).slice(-2000); });
  encoder.stdin!.on('error', () => {}); // reported through the exit code
  const finished = new Promise<number | null>((resolve, reject) => { encoder.once('error', reject); encoder.once('close', code => { ended = true; resolve(code); }); });
  finished.catch(() => { ended = true; });

  try {
    await Promise.all(pages.map(async page => {
      const until = Date.now() + 20_000;
      while (!await page.evaluate<boolean>('window.lessonReady === true')) {
        if (Date.now() > until) throw new HintError('The lesson page did not open.', 'Run "npm run build" once, then try again.');
        await new Promise(r => setTimeout(r, 100));
      }
    }));
    /** A still moment is not photographed again, which skips most of the work for lessons without characters. */
    const paint = async (page: Page, f: number, last: Buffer | null) => {
      const { scene, t, turn } = frames[f];
      if (!await page.evaluate<boolean>(`lessonFrame(${scene}, ${t}, ${turn}, ${f / FPS})`) && last) return last;
      const { data } = await page.send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
      return Buffer.from(data, 'base64');
    };
    const latest: Promise<Buffer | null>[] = pages.map(() => Promise.resolve(null)), ahead: Promise<Buffer | null>[] = [];
    for (let asked = 0, written = 0; written < frames.length; written++) {
      for (; asked < frames.length && ahead.length < pages.length * 2; asked++) {
        const who = asked % pages.length, f = asked, next = latest[who].then(last => paint(pages[who], f, last));
        next.catch(() => {}); // reported below, when it is this picture's turn
        latest[who] = next; ahead.push(next);
      }
      const picture = await Promise.race([ahead.shift()!, finished.then(() => null)]);
      if (signal.aborted) throw new Error('Cancelled');
      if (ended || !picture) throw new Error(`ffmpeg stopped: ${log.trim() || 'no reason given'}`);
      if (!encoder.stdin!.write(picture)) await Promise.race([once(encoder.stdin!, 'drain'), finished]);
      if (written % 15 === 0) progress(`${Math.floor(written / frames.length * 100)}%`);
    }
    encoder.stdin!.end();
    progress('Saving');
    if (await finished !== 0) throw new Error(`ffmpeg could not make the video: ${log.trim()}`);
    renameSync(part, file);
    return videoInfo(topicId, look)!;
  } finally {
    if (!ended) { encoder.kill(); await finished.catch(() => {}); }
    await Promise.all(pages.map(p => p.close()));
    rmSync(part, { force: true });
  }
}
