// Makes the demo videos: `npm run demo`, or only one of them with `npm run demo -- wide` or `npm run demo -- tall`.
// The film is a web page that is made of the app's own parts (demo/film.tsx). The voice comes from the app too, or from you: see demo/script.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { captionFile } from '../demo/captions.ts';
import { POSTER, TALL, WIDE } from '../demo/script.ts';
import { EFFECTS, FPS, mix, record, wav, type Sound } from '../demo/voice.ts';
import { openPage } from '../src/server/browser.ts';
import { paths } from '../src/server/paths.ts';
import { draw, findFfmpeg } from '../src/server/video.ts';

const only = process.argv[2], ffmpeg = findFfmpeg();
if (!ffmpeg) throw new Error('Install ffmpeg first, then run this again.');
if (!existsSync(join(paths.voice, 'ready.json'))) throw new Error('Install the natural voice first: npm run voice');

/** As loud as other videos on the web. The whole sound is measured first, so nothing gets louder or quieter while it plays. */
function loudness(file: string) {
  const { stderr } = spawnSync(ffmpeg!, ['-hide_banner', '-i', file, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true });
  const m = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)) as Record<string, string>;
  return `[1:a]loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000[a]`;
}

const temp = mkdtempSync(join(tmpdir(), 'learnwithyouragent-film-')), server = await createServer({ logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false } });
try {
  await server.listen();
  const url = `${server.resolvedUrls!.local[0]}demo/index.html`, ready = '!!window.demo?.start';
  mkdirSync('release', { recursive: true });
  for (const [shape, script, output, size] of [
    ['wide', WIDE, 'site/demo.mp4', { width: 1920, height: 1080 }],
    ['tall', TALL, 'release/demo-tall.mp4', { width: 1080, height: 1920 }], // for LinkedIn and other feeds, not for the website
  ] as const) {
    if (only && only !== shape) continue;
    const say = (text: string) => process.stdout.write(`\r${output}: ${text.padEnd(20)}`);
    say('speaking');
    const { track, tape } = await record(script), start = `demo.start(${JSON.stringify(track)}, ${shape === 'tall'})`;

    const page = await openPage(url, size);
    try {
      while (!await page.evaluate<boolean>(ready).catch(() => false)) await new Promise(r => setTimeout(r, 100));
      const sounds = await page.evaluate<Sound[]>(start);
      writeFileSync(join(temp, 'sound.wav'), wav(mix([{ at: 0, sound: tape, volume: 1 }, ...sounds.map(s => ({ at: s.at + 1 / FPS, sound: EFFECTS[s.kind], volume: 1 }))], track.seconds)));
      if (shape === 'wide') {
        const picture = async (file: string, show: string, width: number, height: number, scale = 1) => {
          await page.evaluate(`${show}; new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
          const { data } = await page.send<{ data: string }>('Page.captureScreenshot', { ...(file.endsWith('.png') ? { format: 'png' } : { format: 'jpeg', quality: 86 }), clip: { x: 0, y: 0, width, height, scale } });
          writeFileSync(file, Buffer.from(data, 'base64'));
        };
        await picture('site/demo.jpg', `demo.draw(${track.lines.find(l => l.id === POSTER.id)!.end + POSTER.after})`, 1920, 1080, 2 / 3);
        await picture('site/preview.png', 'demo.picture("link")', 1200, 630);
        await picture('docs/images/demo.jpg', 'demo.picture("readme")', 1920, 1080, 5 / 6);
        writeFileSync('site/demo.vtt', captionFile(track));
      }
    } finally { await page.close(); }

    await draw({
      ffmpeg, size, url, ready, prepare: start, frames: Math.round(track.seconds * FPS), picture: f => `demo.draw(${f / FPS})`,
      sound: [join(temp, 'sound.wav')], mix: [loudness(join(temp, 'sound.wav'))], output: ['-preset', 'slow', '-tune', 'animation', '-crf', '25', '-metadata', 'title=Learn With Your Agent', output], progress: say,
    });
    say(`${track.seconds.toFixed(1)} seconds, ${(statSync(output).size / 1e6).toFixed(1)} MB\n`);
  }
} finally {
  await server.close();
  rmSync(temp, { recursive: true, force: true });
}
