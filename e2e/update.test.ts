// The update button, the way it works for somebody who downloaded the app: RELEASE points at an unpacked .zip. A stand-in for
// GitHub offers the same files with a higher number. An update that breaks can never be repaired by another update, so this runs for every release.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { zipSync, type Zippable } from 'fflate';
import type { UpdateStatus } from '../src/shared/schema.ts';
import { REPOSITORY, ZIPS } from '../src/shared/text.ts';

const windows = process.platform === 'win32', release = process.env.RELEASE, NEXT = '99.0.0';
const place = mkdtempSync(join(tmpdir(), "it's an update & (test) ção ")), home = join(place, 'home'), folder = join(place, 'the app'), port = 20_000 + Math.floor(Math.random() * 20_000);
const { PATH: _, Path: __, ...rest } = process.env, bare = windows ? join(process.env.SystemRoot!, 'System32') : '/usr/bin:/bin';
const starts: { stop: () => Promise<void> }[] = [];
after(async () => { for (const s of starts) await s.stop(); server.close(); rmSync(place, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); });

/** The same app with another number. */
function nextZip() {
  const files: Zippable = {};
  for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) if (f.isFile()) {
    const full = join(f.parentPath, f.name), name = relative(folder, full).split(sep).join('/');
    files[name] = name === 'app/package.json' ? Buffer.from(readFileSync(full, 'utf8').replace(/"version": "[^"]+"/, `"version": "${NEXT}"`)) : readFileSync(full);
  }
  return Buffer.from(zipSync(files, { level: 1 }));
}
let zip = Buffer.alloc(0), asked = 0;
const file = `learnwithyouragent-${ZIPS[`${process.platform}-${process.arch}`]}.zip`;
const server = createServer((q, a) => {
  asked++;
  if (q.url === '/zip') a.writeHead(200, { 'content-length': zip.length }).end(zip);
  else a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tag_name: `v${NEXT}`, html_url: `${REPOSITORY}/releases/tag/v${NEXT}`, assets: [{ name: file, size: zip.length, digest: `sha256:${createHash('sha256').update(zip).digest('hex')}`, browser_download_url: `${REPOSITORY}/releases/download/v${NEXT}/${file}` }] }));
});

function open(startFile: string, words: string[] = []) {
  const env = { ...rest, PATH: bare, LEARNWITHYOURAGENT_HOME: home, TEMP: place, TMP: place, TMPDIR: place, NODE_OPTIONS: `--import=${pathToFileURL(join(place, 'internet.mjs'))}` }, args = [...words, '--no-open', '--port', String(port)];
  const child = windows ? spawn('cmd.exe', ['/d', '/s', '/c', `""${startFile}" ${args.join(' ')}"`], { env, windowsHide: true, windowsVerbatimArguments: true }) : spawn(startFile, args, { env });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { said += d; });
  const ended = new Promise<number | null>(ok => { child.on('close', ok); });
  const stop = async () => { if (windows) try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* it ended already */ } else child.kill(); await ended; };
  const all = { said: () => said, ended, stop, open: () => child.exitCode === null };
  starts.push(all);
  return all;
}
const api = <T>(path: string, method = 'GET', json?: unknown) => fetch(`http://127.0.0.1:${port}/api${path}`, { method, headers: { 'x-app': '1', 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined }).then(r => r.json() as Promise<T>);
/** Starts the line that the settings show, like Claude Code or Codex do, and says hello. */
function speakMcp(line: string) {
  const [command, ...args] = line.match(/"[^"]+"|\S+/g)!.map(part => part.replaceAll('"', '')), child = spawn(command, args, { env: { ...rest, PATH: bare, LEARNWITHYOURAGENT_HOME: home }, windowsHide: true });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })}\n`);
  return new Promise<string>((ok, fail) => {
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { said += d; if (said.includes('serverInfo')) child.stdin.end(); });
    child.on('error', fail).on('close', () => ok(said));
  });
}
async function until<T>(what: () => Promise<T | null | false | undefined>, why: () => string, seconds = 120): Promise<T> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) { const it = await what().catch(() => null); if (it) return it; }
  throw new Error(why());
}

test('the button gets the new version, and the same window goes on with it', { skip: !release && 'needs an unpacked release', timeout: 300_000 }, async () => {
  await cp(resolve(release!), folder, { recursive: true }); // cpSync of Node.js 24 loses the accents of a folder on Windows
  zip = nextZip();
  await new Promise<void>(ok => { server.listen(0, '127.0.0.1', ok); });
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`, first = join(folder, windows ? 'start.cmd' : 'start.command');
  writeFileSync(join(place, 'internet.mjs'), `const real = globalThis.fetch; globalThis.fetch = (url, o) => real(String(url).startsWith('https://api.github.com/') ? '${at}/latest' : String(url).startsWith('https://github.com/') ? '${at}/zip' : url, o);`);

  const app = open(first), now = (JSON.parse(readFileSync(join(folder, 'app', 'package.json'), 'utf8')) as { version: string }).version;
  const before = await until(() => api<UpdateStatus>('/update'), app.said);
  assert.deepEqual([before.version, before.next?.version, before.next?.button], [now, NEXT, true]);
  await api('/settings', 'PUT', { newPerDay: 17 });

  let steps = '';
  await api('/update', 'POST');
  const later = await until(async () => { const s = await api<UpdateStatus>('/update'); steps += `${s.going?.step ?? ''} `; if (s.problem) throw assert.fail(`${s.problem.message} ${s.problem.hint}\n${app.said()}`); return s.version === NEXT && s; }, () => `${steps}\n${app.said()}`);
  assert.deepEqual([later.next, later.going], [null, undefined], 'nothing newer is left');
  assert.ok(app.open(), 'the window stayed');
  assert.equal((await api<{ settings: { newPerDay: number } }>('/state')).settings.newPerDay, 17, 'with the same data');
  assert.equal(app.said().match(/http:\/\/localhost:/g)?.length, 2, app.said());
  assert.ok(existsSync(join(home, 'versions', `data-of-${now}.db`)), 'and a copy of it from before');
  if (!windows) assert.ok(statSync(join(home, 'versions', NEXT, 'app', 'node', 'node')).mode & 0o100);

  const { mcp } = await api<{ mcp: string }>('/setup');
  assert.ok(!mcp.includes(NEXT), 'another program keeps its line when this version goes one day');
  assert.match(await speakMcp(mcp), /"serverInfo":\{[^}]*"version":"99\.0\.0"/, mcp);

  const again = open(first);
  assert.equal(await again.ended, 0, again.said());
  await app.stop();
  await assert.rejects(api('/update'), 'the app ends with its window');

  // The next day, with the start file that always stays. And an older app that somebody opens again also finds the newest version.
  for (const start of [join(home, 'versions', windows ? 'start.cmd' : 'start.command'), first]) {
    const next = open(start);
    assert.equal((await until(() => api<UpdateStatus>('/update'), next.said)).version, NEXT);
    await next.stop();
  }
  assert.equal(asked, 2, 'GitHub: once for the number, once for the file');
  assert.match(await (async () => { const help = open(join(home, 'versions', windows ? 'start.cmd' : 'start.command'), ['--help']); await help.ended; return help.said(); })(), new RegExp(`Learn With Your Agent ${NEXT.replaceAll('.', '\\.')}`), 'and words behind the start file still arrive');
});
