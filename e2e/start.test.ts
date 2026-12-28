// The start files, run the way a double-click runs them. RELEASE points at an unpacked .zip, which has to start on a computer without Node.js.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const windows = process.platform === 'win32', release = process.env.RELEASE, folder = resolve(release ?? '.'), home = mkdtempSync(join(tmpdir(), 'start-test-')), port = 20_000 + Math.floor(Math.random() * 20_000);
const { PATH: _, Path: __, ...rest } = process.env, path = process.env.PATH ?? process.env.Path;
const bare = windows ? join(process.env.SystemRoot!, 'System32') : '/usr/bin:/bin';

function start(PATH = release ? bare : path, command: string[] = [], folderOfData = home) {
  const env = { ...rest, PATH, LEARNWITHYOURAGENT_HOME: folderOfData }, args = [...command, '--no-open', '--port', String(port)];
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

test('an AI reads what to ask, and saves the answers while the app is open', async () => {
  const setup = async (word: string[] = [], at?: string) => { const run = start(undefined, ['setup', ...word], at); opened.push(run); return { code: await run.ended, said: run.said() }; };
  const guide = await setup();
  assert.equal(guide.code, 0, guide.said);
  assert.match(guide.said, /1\. WHAT TO ASK[\s\S]*answers\.json[\s\S]*tell-me-about-yourself/);
  const early = await setup(['save']);
  assert.match(early.said, /^\s*Nothing saved: there is no file/);
  assert.equal(early.code, 1, 'the start file hands on that it did not work');

  writeFileSync(join(home, 'answers.json'), JSON.stringify({ native: { code: 'pt-BR', name: 'Portuguese' }, target: { code: 'en-US', name: 'English' }, level: 'B1', purposes: ['interview'], goal: 'Tenho uma entrevista em inglês.', struggles: ['freeze'], stuck: 'Na hora de falar, dá um branco.' }));
  const closed = join(home, 'answers.json', 'closed'), inside = await setup([], closed), refused = await setup(['save'], closed); // a folder that nobody can make, like the home folder in a sandbox
  assert.equal(inside.code, 0, inside.said); assert.match(inside.said, /1\. WHAT TO ASK/);
  assert.equal(refused.code, 1); assert.match(refused.said, /^\s*Nothing saved: this command runs in a sandbox/);

  const saved = await setup(['save', join(home, 'answers.json')]); // "setup save" alone takes the usual file
  assert.equal(saved.code, 0, saved.said);
  assert.match(saved.said, /Saved\. The plan: 1\. /);
  const state = await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-app': '1' } }).then(r => r.json() as Promise<{ profile: { stuck: string } | null; plan: { units: unknown[] } | null }>);
  assert.deepEqual([state.profile?.stuck, state.plan?.units.length], ['Na hora de falar, dá um branco.', 4], 'the open page goes on by itself');
});

test('without Node.js it says what to install', { skip: release && 'Node.js is inside' }, async () => {
  const app = start(bare);
  opened.push(app);
  assert.equal(await app.ended, 1);
  assert.match(app.said(), /The app needs Node\.js, a free program\./);
});
