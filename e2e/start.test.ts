// The start files, run the way a double-click runs them. RELEASE points at an unpacked .zip, which has to start on a computer without Node.js.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const windows = process.platform === 'win32', release = process.env.RELEASE, folder = resolve(release ?? '.'), home = mkdtempSync(join(tmpdir(), 'start-test-')), port = 20_000 + Math.floor(Math.random() * 20_000);
const { PATH: _, Path: __, ...rest } = process.env, path = process.env.PATH ?? process.env.Path;
const bare = windows ? join(process.env.SystemRoot!, 'System32') : '/usr/bin:/bin';

function start(PATH = release ? bare : path) {
  const env = { ...rest, PATH, LEARNWITHYOURAGENT_HOME: home }, args = ['--no-open', '--port', String(port)];
  const child = windows ? spawn('cmd.exe', ['/d', '/s', '/c', `""${join(folder, 'start.cmd')}" ${args.join(' ')}"`], { env, windowsHide: true, windowsVerbatimArguments: true }) : spawn(join(folder, 'start.command'), args, { env });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', d => { said += d; });
  const ended = new Promise<number | null>(ok => { child.on('close', ok); });
  const stop = async () => { if (windows) try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* it ended already */ } else child.kill(); await ended; };
  return { said: () => said, ended, stop };
}
const opened: { stop: () => Promise<void> }[] = [];
after(async () => { for (const s of opened) await s.stop(); rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); });

test('a double-click starts the app, and a second one finds it', { timeout: 180_000 }, async () => {
  const app = start();
  opened.push(app);
  let page = '';
  while (!page) { page = await fetch(`http://127.0.0.1:${port}/`).then(r => r.text(), () => ''); if (!page) await sleep(200); }
  assert.match(page, /<title>Learn With Your Agent<\/title>/);
  assert.match(app.said(), new RegExp(`http://localhost:${port}\\s+\\p{L}`, 'u'), 'the address, and then what to do with this window, in the language of the computer');
  const answer = await fetch(`http://127.0.0.1:${port}/api/plan`, { method: 'POST', headers: { 'x-app': '1', 'x-language': 'pt', 'content-type': 'application/json' }, body: '{"useAgent":false}' }).then(r => r.json() as Promise<{ error: string }>);
  assert.equal(answer.error, 'Responda às primeiras perguntas antes disso.', 'the languages are in the package');

  const again = start();
  opened.push(again);
  assert.equal(await again.ended, 0, again.said());
  assert.ok(again.said().includes(`http://localhost:${port}`), again.said());
});

test('without Node.js it says what to install', { skip: release && 'Node.js is inside' }, async () => {
  const app = start(bare);
  opened.push(app);
  assert.equal(await app.ended, 1);
  assert.match(app.said(), /The app needs Node\.js, a free program\./);
});
