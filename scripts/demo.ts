// Makes the film: `npm run demo`, or only some of it with `npm run demo -- tall`, `npm run demo -- wide pt` or `npm run demo -- pictures`.
// It is a web page that is made of the app's own parts (demo/film.tsx). The voices come from the app too, or from you: see demo/script.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { FILM, TEXT, type Language } from '../demo/script.ts';
import { EFFECTS, FPS, mix, record, wav, type Sound } from '../demo/voice.ts';
import { openPage } from '../src/server/browser.ts';
import { paths } from '../src/server/paths.ts';
import { draw, findFfmpeg } from '../src/server/video.ts';

const wanted = process.argv.slice(2), ffmpeg = findFfmpeg();
if (!ffmpeg) throw new Error('Install ffmpeg first, then run this again.');
if (!existsSync(join(paths.voice, 'ready.json'))) throw new Error('Install the natural voice first: npm run voice');

/** As loud as other videos on the web. The whole sound is measured first, so nothing gets louder or quieter while it plays. */
function loudness(file: string) {
  const { stderr } = spawnSync(ffmpeg!, ['-hide_banner', '-i', file, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true });
  const m = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)) as Record<string, string>;
  return `[1:a]loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000[a]`;
}

const SHAPES = {
  tall: { size: { width: 1080, height: 1920 }, output: (l: Language) => `release/demo-tall.${l}.mp4` }, // for LinkedIn, Instagram and other feeds, not for the website
  wide: { size: { width: 1920, height: 1080 }, output: (l: Language) => `site/demo.${l}.mp4` },
};
const pick = <T extends string>(all: T[]) => { const some = all.filter(x => wanted.includes(x)); return some.length ? some : all; };
const temp = mkdtempSync(join(tmpdir(), 'learnwithyouragent-film-')), server = await createServer({ logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false } });
try {
  await server.listen();
  const url = `${server.resolvedUrls!.local[0]}demo/index.html`, ready = '!!window.demo?.start';
  mkdirSync('release', { recursive: true });
  for (const language of pick(Object.keys(TEXT) as Language[])) {
    const { track, tape } = await record(FILM, language);
    for (const shape of pick(Object.keys(SHAPES) as (keyof typeof SHAPES)[])) {
      const { size, output } = SHAPES[shape], file = output(language), start = `demo.start(${JSON.stringify(track)}, '${shape}', '${language}')`, say = (text: string) => process.stdout.write(`\r${file}: ${text.padEnd(20)}`);
      const page = await openPage(url, size);
      try {
        while (!await page.evaluate<boolean>(ready).catch(() => false)) await new Promise(r => setTimeout(r, 100));
        const sounds = await page.evaluate<Sound[]>(start);
        writeFileSync(join(temp, 'sound.wav'), wav(mix([{ at: 0, sound: tape, volume: 1 }, ...sounds.map(s => ({ at: s.at + 1 / FPS, sound: EFFECTS[s.kind], volume: 1 }))], track.seconds)));
        const picture = async (to: string, show: string, width: number, height: number, scale = 1) => {
          await page.evaluate(`${show}; new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
          const { data } = await page.send<{ data: string }>('Page.captureScreenshot', { ...(to.endsWith('.png') ? { format: 'png' } : { format: 'jpeg', quality: 86 }), clip: { x: 0, y: 0, width, height, scale } });
          writeFileSync(to, Buffer.from(data, 'base64'));
        };
        // What people see before they press play.
        if (shape === 'wide') await picture(`site/demo.${language}.jpg`, 'demo.draw(1.5)', 1920, 1080, 2 / 3);
        if (shape === 'wide' && language === 'en') {
          await picture('site/preview.png', 'demo.picture("link")', 1200, 630);
          await picture('docs/images/demo.jpg', 'demo.picture("readme")', 1920, 1080, 5 / 6);
        }
      } finally { await page.close(); }
      if (wanted.includes('pictures')) continue;
      await draw({
        ffmpeg, size, url, ready, prepare: start, frames: Math.round(track.seconds * FPS), picture: f => `demo.draw(${f / FPS})`,
        sound: [join(temp, 'sound.wav')], mix: [loudness(join(temp, 'sound.wav'))], output: ['-preset', 'slow', '-crf', '21', '-metadata', 'title=Learn With Your Agent', file], progress: say,
      });
      say(`${track.seconds.toFixed(1)} seconds, ${(statSync(file).size / 1e6).toFixed(1)} MB\n`);
    }
  }
} finally {
  await server.close();
  rmSync(temp, { recursive: true, force: true });
}
