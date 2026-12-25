// npm run release: the two files of a GitHub release.
// The .tgz is for `npx`. The .zip is for everybody else: unpack it and double-click the start file. Nothing is downloaded or built.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { findNpm } from '../src/server/bin.ts';

const npm = findNpm()!, { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string; version: string };
const run = (args: string[], cwd = '.') => execFileSync(npm.file, [...npm.prefix, ...args, '--no-audit', '--no-fund', '--loglevel=error'], { cwd, stdio: 'inherit' });
rmSync('release', { recursive: true, force: true });
rmSync('dist', { recursive: true, force: true });
mkdirSync('release');
run(['pack', '--pack-destination', 'release']);

const folder = mkdtempSync(join(tmpdir(), 'release-'));
for (const f of ['dist', 'packs', 'package.json', 'package-lock.json', 'README.md', 'LICENSE', 'start.cmd', 'start.command', 'scripts/start.js']) cpSync(f, join(folder, f), { recursive: true });
run(['ci', '--omit=dev', '--ignore-scripts'], folder);

const files: Zippable = {};
for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const full = join(f.parentPath, f.name), path = relative(folder, full).split(sep).join('/');
  // A Mac only starts a file that carries the mark of a program.
  files[`${name}/${path}`] = [readFileSync(full), { os: 3, attrs: (path === 'start.command' ? 0o100755 : 0o100644) << 16 }];
}
writeFileSync(`release/${name}.zip`, zipSync(files, { level: 9 }));
rmSync(folder, { recursive: true, force: true });
for (const f of readdirSync('release')) console.log(`release/${f}  ${(statSync(join('release', f)).size / 1e6).toFixed(1)} MB`);
