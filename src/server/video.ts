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
import { locale, t } from '../shared/i18n.ts';
import { paths } from './paths.ts';
import type { Spoken } from './voice.ts';

export const FPS = 30;
const SIZE = { width: 1920, height: 1080 };
/** Taking the pictures is the slow part, and one browser uses little more than one processor core for it. So a few browsers take turns. */
const PAINTERS = Math.max(1, Math.min(3, Math.floor(availableParallelism() / 2)));

export const findFfmpeg = () => process.env.LEARNWITHYOURAGENT_FFMPEG ?? findBin('ffmpeg')?.file ?? null;
export function videoTools() {
  const missing = [findBrowser() ? '' : t('Chrome or Edge'), findFfmpeg() ? '' : 'ffmpeg'].filter(Boolean);
  return { ready: !missing.length, missing };
}
/** Every look has its own file, so a new one never replaces a video you already have. */
export const videoFile = (topicId: string, look: Look) => (/^[\w-]{1,80}$/.test(topicId) ? join(paths.videos, `${topicId}${look === 'text' ? '' : `.${look}`}.mp4`) : null);
export const videoInfo = (topicId: string, look: Look) => { const f = videoFile(topicId, look); return f && existsSync(f) ? { version: Math.round(statSync(f).mtimeMs) } : null; };

type Options = { topicId: string; title: string; lesson: Lesson; look: Look; sound: (Spoken | null)[]; base: string; signal: AbortSignal; progress: (text: string) => void };

export async function renderVideo({ topicId, title, lesson, look, sound, base, signal, progress }: Options) {
  const ffmpeg = findFfmpeg(), file = videoFile(topicId, look), voices = sound.filter(s => s !== null);
  if (!ffmpeg || !findBrowser()) throw new HintError(t('To make videos, install {programs}.', { programs: videoTools().missing.join(', ') }), t('Then start the app again.'));
  if (!file) throw new Error('This topic cannot be saved as a video.');
  if (voices.length < lesson.scenes.length) throw new HintError(t('This lesson has no natural voice yet.'), t('Install the natural voice in Settings first. Then make the video.'));

  // Every scene lasts as long as its narration, plus a breath. Quotes leave room to say the sentence out loud.
  const scenes = lesson.scenes.map((s, i) => {
    const talk = voices[i].marks.at(-1)?.end ?? 1, turn = turnSeconds(s), pause = turn || (i === lesson.scenes.length - 1 ? 1.6 : 0.45), frames = Math.ceil((talk + pause) * FPS);
    return { talk, turn, frames, seconds: frames / FPS };
  });
  const frames = scenes.flatMap((s, scene) => Array.from({ length: s.frames }, (_, f) => { const t = f / FPS, over = t >= s.talk; return { scene, t: over ? 1e4 : t, turn: over && s.turn ? Math.min(1, (t - s.talk) / s.turn) : null }; })), part = `${file}.part.mp4`;

  progress(t('Opening the lesson'));
  try {
    await draw({
      ffmpeg, frames: frames.length, size: SIZE, url: `${base}/?language=${locale()}#/render/${encodeURIComponent(topicId)}/${look}`, ready: 'window.lessonReady === true', signal, progress,
      // Without a graphics chip, 3D is drawn by the processor. Windows does that by itself, elsewhere the browser wants to be asked.
      browser: look === '3d' && process.platform !== 'win32' ? ['--enable-unsafe-swiftshader'] : [],
      picture: f => { const { scene, t, turn } = frames[f]; return `lessonFrame(${scene}, ${t}, ${turn}, ${f / FPS})`; },
      sound: voices.map(v => v.file), mix: [
        ...scenes.map((s, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,apad,atrim=0:${s.seconds.toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`),
        `${scenes.map((_, i) => `[a${i}]`).join('')}concat=n=${scenes.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]`,
      ],
      output: ['-preset', 'veryfast', '-crf', '19', '-metadata', `title=${title}`, part],
    });
    renameSync(part, file);
    return videoInfo(topicId, look)!;
  } finally { rmSync(part, { force: true }); }
}

type Drawing = {
  ffmpeg: string; size: { width: number; height: number }; url: string; browser?: string[]; /** true in the page when it can draw */ ready: string; /** runs in the page once, before the first picture */ prepare?: string;
  frames: number; /** draws one picture in the page, and says whether anything changed */ picture: (frame: number) => string;
  sound: string[]; /** ffmpeg filters that make [a] out of the sounds, which are the inputs from 1 on */ mix: string[]; output: string[]; signal?: AbortSignal; progress: (text: string) => void;
};
/**
 * An iPhone refuses files that a computer plays without a word. So: four reference frames at most, which is what level 4.0
 * allows, and plain colour marks. The pictures from the browser carry a colour profile, and it has to stay out of the file.
 */
const PLAYS_ANYWHERE = ['-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.0', '-refs', '4', '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '128k'];

/** A page draws, ffmpeg writes the file. The demo videos of this project are made with it too. */
export async function draw({ ffmpeg, size, url, browser = [], ready, prepare, frames, picture, sound, mix, output, signal, progress }: Drawing) {
  const opened = await Promise.allSettled(Array.from({ length: PAINTERS }, () => openPage(url, { ...size, args: browser })));
  const pages = opened.flatMap(o => (o.status === 'fulfilled' ? [o.value] : []));
  if (!pages.length) throw (opened[0] as PromiseRejectedResult).reason;
  const encoder = spawn(ffmpeg, [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0', ...sound.flatMap(file => ['-i', file]),
    '-filter_complex', ['[0:v]scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,sidedata=mode=delete,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709[v]', ...mix].join(';'),
    '-map', '[v]', '-map', '[a]', ...PLAYS_ANYWHERE, '-movflags', '+faststart', ...output,
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let log = '', ended = false;
  encoder.stderr!.on('data', d => { log = (log + d).slice(-2000); });
  encoder.stdin!.on('error', () => {}); // reported through the exit code
  const finished = new Promise<number | null>((resolve, reject) => { encoder.once('error', reject); encoder.once('close', code => { ended = true; resolve(code); }); });
  finished.catch(() => { ended = true; });

  try {
    await Promise.all(pages.map(async page => {
      const until = Date.now() + 20_000;
      while (!await page.evaluate<boolean>(ready)) {
        if (Date.now() > until) throw new HintError(t('The page with the pictures did not open.'), t('Start the app again, then try once more.'));
        await new Promise(r => setTimeout(r, 100));
      }
      if (prepare) await page.evaluate(prepare);
    }));
    /** A still moment is not photographed again, which skips most of the work for lessons without characters. */
    const paint = async (page: Page, f: number, last: Buffer | null) => {
      if (!await page.evaluate<boolean>(picture(f)) && last) return last;
      const { data } = await page.send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
      return Buffer.from(data, 'base64');
    };
    const latest: Promise<Buffer | null>[] = pages.map(() => Promise.resolve(null)), ahead: Promise<Buffer | null>[] = [];
    for (let asked = 0, written = 0; written < frames; written++) {
      for (; asked < frames && ahead.length < pages.length * 2; asked++) {
        const who = asked % pages.length, f = asked, next = latest[who].then(last => paint(pages[who], f, last));
        next.catch(() => {}); // reported below, when it is this picture's turn
        latest[who] = next; ahead.push(next);
      }
      const image = await Promise.race([ahead.shift()!, finished.then(() => null)]);
      if (signal?.aborted) throw new Error('Cancelled');
      if (ended || !image) throw new Error(t('{program} stopped: {problem}', { program: 'ffmpeg', problem: log.trim() || '?' }));
      if (!encoder.stdin!.write(image)) await Promise.race([once(encoder.stdin!, 'drain'), finished]);
      if (written % 15 === 0) progress(`${Math.floor(written / frames * 100)}%`);
    }
    encoder.stdin!.end();
    progress(t('Saving'));
    if (await finished !== 0) throw new Error(t('{program} stopped: {problem}', { program: 'ffmpeg', problem: log.trim() || '?' }));
  } finally {
    if (!ended) { encoder.kill(); await finished.catch(() => {}); }
    await Promise.all(pages.map(p => p.close()));
  }
}
