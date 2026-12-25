// Starts the app from its folder. A downloaded copy of the code first gets its packages and builds its pages.
// Plain JavaScript on purpose: an old Node.js can read it too, so it can say what is wrong.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..'));
const stop = text => { console.error(`\n${text}\n`); process.exit(1); };
if (Number(process.versions.node.split('.')[0]) < 24) stop(`This app needs Node.js 24 or newer. This computer has version ${process.versions.node}.\nThe new version is free: https://nodejs.org/en/download`);

const code = existsSync('src');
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
