// Starts the app from its folder. A downloaded copy of the code first gets its packages and builds its pages.
// Plain JavaScript on purpose: an old Node.js can read it too, so it can say what is wrong.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), code = existsSync(join(root, 'src')), windows = process.platform === 'win32';
const stop = text => { console.error(`\n${text}\n`); process.exit(1); };
if (Number(process.versions.node.split('.')[0]) < 24) stop(`This app needs Node.js 24 or newer. This computer has version ${process.versions.node}.\nThe new version is free: https://nodejs.org/en/download`);

if (process.argv[2] === '--inside') await app(); else keepWindow();

/**
 * This program stays as long as its window, and the app runs inside it as a second one. So the app can replace itself: the
 * update button (src/server/update.ts) puts a newer version next to the data, the app ends with the number 75, and then the
 * newest version starts in the same window.
 *
 * People already have versions that count on this. So "versions/newest.txt", "versions/1.2.3/app/scripts/start.js", --inside
 * and the number 75 have to keep their meaning.
 */
function keepWindow() {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), args = process.argv.slice(2);
  /** The folder of the newest version: this one, or the one that the update button made. A copy of the code always runs its own code. */
  const newest = () => {
    try {
      const versions = join(process.env.LEARNWITHYOURAGENT_HOME || join(homedir(), '.learnwithyouragent'), 'versions');
      const name = readFileSync(join(versions, 'newest.txt'), 'utf8').trim(), folder = join(versions, name, 'app');
      if (!code && /^\d+\.\d+\.\d+$/.test(name) && name.localeCompare(version, 'en', { numeric: true }) > 0 && existsSync(join(folder, 'scripts', 'start.js'))) return folder;
    } catch { /* nobody pressed the button yet, or an AI runs this where it cannot see the folder */ }
    return root;
  };
  let running;
  const start = again => {
    const folder = newest(), node = join(folder, 'node', windows ? 'node.exe' : 'node');
    running = spawn(existsSync(node) ? node : process.execPath, [...process.execArgv, join(folder, 'scripts', 'start.js'), '--inside', ...args, ...(again ? ['--no-open'] : [])], { cwd: folder, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    running.on('error', e => stop(e.message));
    running.on('exit', number => { if (number === 75) start(true); else process.exit(number ?? 1); });
  };
  start(false);
  // Windows tells every program of a window that it closes. Elsewhere the news may only arrive here.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { if (!windows) running.kill(signal); });
}

async function app() {
  process.chdir(root);
  if (process.channel) { process.on('disconnect', () => process.emit('SIGHUP')); process.channel.unref(); } // without its window, the app ends too
  if (code) {
    const { findNpm } = await import('../src/server/bin.ts');
    const packages = file => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).packages : {});
    const want = packages('package-lock.json'), have = packages('node_modules/.package-lock.json');
    const run = (file, args) => spawnSync(file, args, { stdio: 'inherit' }).status === 0;
    if (Object.keys(want).some(name => name && !want[name].optional && have[name]?.version !== want[name].version)) {
      console.log('Getting the packages of the app. This happens once and takes about a minute.');
      const npm = findNpm();
      if (!npm || !run(npm.file, [...npm.prefix, 'ci', '--no-audit', '--no-fund', '--loglevel=error'])) stop('The packages could not be downloaded. Check your internet connection and start again.');
    }
    if (!run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'])) stop('The pages could not be built. The lines above say why.');
  }
  await import(code ? '../src/server/cli.ts' : '../dist/server/cli.js');
}
