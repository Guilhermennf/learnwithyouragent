// npm run release: the files of a GitHub release, for the system that this runs on.
// The .zip is for everybody: unpack it and double-click the start file. Node.js is inside, so nothing gets installed or built.
// The .tgz is for people who have Node.js already and like `npx`. It is the same on every system.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { findNpm } from '../src/server/bin.ts';

/** The website links to these names. */
const SYSTEMS: Record<string, string> = { 'win32-x64': 'windows', 'darwin-arm64': 'mac', 'darwin-x64': 'mac-intel', 'linux-x64': 'linux' };
const system = SYSTEMS[`${process.platform}-${process.arch}`], npm = findNpm()!, { name, version } = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string; version: string };
if (!system) throw new Error(`No release for ${process.platform} ${process.arch}.`);
if (!readFileSync('README.md', 'utf8').includes(`/v${version}/${name}-${version}.tgz`)) throw new Error(`The npx command in README.md is not the one of version ${version}.`);
/** Every file of a folder, ready for a .zip. A Mac only starts a file that carries the mark of a program. */
function all(folder: string, want = (_path: string) => true) {
  const files: Zippable = {};
  for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    const full = join(f.parentPath, f.name), path = relative(folder, full).split(sep).join('/');
    if (f.isFile() && want(path)) files[path] = [readFileSync(full), { os: 3, attrs: (path === 'start.command' || path === 'app/node/node' ? 0o100755 : 0o100644) << 16 }];
  }
  return files;
}

rmSync('release', { recursive: true, force: true });
rmSync('dist', { recursive: true, force: true });
mkdirSync('release');
execFileSync(npm.file, [...npm.prefix, 'pack', '--pack-destination', 'release', '--loglevel=error'], { stdio: 'inherit' }); // builds first

/** On top there is only the file to open. Everything else is in one folder that nobody has to look at. */
const folder = mkdtempSync(join(tmpdir(), 'release-')), app = join(folder, 'app'), start = system === 'windows' ? 'start.cmd' : 'start.command';
cpSync(start, join(folder, start));
for (const f of ['dist', 'packs', 'locales', 'package.json', 'README.md', 'LICENSE', 'scripts/start.js']) cpSync(f, join(app, f), { recursive: true });

// Node.js itself, and npm, which installs the natural voice when somebody wants it.
const node = join(app, 'node'), from = dirname(process.execPath), cli = [join(from, 'node_modules'), join(from, '..', 'lib', 'node_modules')].map(d => join(d, 'npm')).find(d => existsSync(join(d, 'bin', 'npm-cli.js')));
if (!cli) throw new Error('This Node.js has no npm next to it.');
mkdirSync(node);
cpSync(process.execPath, join(node, basename(process.execPath)));
writeFileSync(join(node, 'npm.zip'), zipSync(all(cli, path => !/^(docs|man)\//.test(path)), { level: 9 })); // one file, because 1,500 make unpacking slow
const license = [from, join(from, '..')].map(d => join(d, 'LICENSE')).find(f => existsSync(f));
if (license) cpSync(license, join(node, 'LICENSE'));
else if (process.env.CI) throw new Error('The licence of Node.js has to be in the file.');
else console.log('Only for a test on this computer: the licence of Node.js is missing here.');

const files = all(folder);
writeFileSync(`release/${name}-${system}.zip`, zipSync(files, { level: 9 }));
rmSync(folder, { recursive: true, force: true });
for (const f of readdirSync('release')) console.log(`release/${f}  ${(statSync(join('release', f)).size / 1e6).toFixed(1)} MB`);
console.log(`${Object.keys(files).length} files to unpack.`);
