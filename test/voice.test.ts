import { home, standIn } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../src/server/http.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile } from '../src/server/sqlite.ts';
import type { VoiceStatus } from '../src/shared/schema.ts';

ensureFolders();
const { app, voice } = createApp({ db: openFile(':memory:'), packs: [] });
const call = (path: string, o: { method?: string; json?: unknown; body?: BodyInit; headers?: Record<string, string> } = {}) =>
  app.request(`http://localhost${path}`, { method: o.method ?? (o.json || o.body ? 'POST' : 'GET'), body: o.body ?? (o.json ? JSON.stringify(o.json) : undefined), headers: { host: 'localhost:4747', 'x-app': '1', ...o.headers } }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
const status = async (method = 'GET') => await (await call(method === 'GET' ? '/api/voice' : '/api/voice/install', { method })).json() as VoiceStatus;
const finished = async () => { for (let i = 0; i < 1000; i++) { const s = await status(); if (!s.install) return s; await sleep(20); } throw new Error('The install never ended.'); };

/** Does what npm does here: puts two packages in a folder. The packages answer at once and never touch the network. */
const NPM = `const fs = require('node:fs'), { join } = require('node:path');
fs.writeFileSync(join(process.cwd(), 'asked.txt'), process.argv.slice(2).join(' '));
const add = (name, code) => { const dir = join(process.cwd(), 'node_modules', name); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, main: 'index.js' })); fs.writeFileSync(join(dir, 'index.js'), code); };
add('@huggingface/transformers', "exports.env = {}; exports.pipeline = async (kind, model) => async pcm => ({ text: ' ' + model.split('/')[1] + ' heard ' + pcm.length + ' ' });");
add('kokoro-js', "exports.KokoroTTS = { from_pretrained: async () => ({ generate: async () => ({ audio: new Float32Array(2400).fill(0.1) }) }) };");`;

afterEach(() => { voice.stop(); rmSync(join(home, 'voice'), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
after(() => voice.stop());

test('one button installs the voice, and it works without a restart', async () => {
  const npm = standIn('npm', NPM);
  try {
    assert.deepEqual(await status(), { speech: false, transcribe: false, loading: false });
    assert.equal((await call('/api/voice/transcribe', { body: new ArrayBuffer(640) })).status, 409);

    assert.deepEqual((await status('POST')).install, { step: 'Getting the speech engine', part: 0 });
    await status('POST'); // an impatient second click changes nothing
    const done = await finished();
    assert.deepEqual([done.speech, done.transcribe, done.problem], [true, true, undefined]);

    const { url, marks } = await (await call('/api/voice/speak', { json: { text: 'First one. Then two.' } })).json() as { url: string; marks: { text: string }[] };
    assert.deepEqual(marks.map(m => m.text), ['First one.', 'Then two.']);
    assert.equal((await call(url)).headers.get('content-type'), 'audio/wav');
    const heard = await (await call('/api/voice/transcribe', { body: new Int16Array(8000).buffer })).json();
    assert.deepEqual(heard, { text: 'whisper-base.en heard 8000' });
  } finally { npm.remove(); }
});

test('a failed download says why, and the next try can work', async () => {
  const broken = standIn('npm', "console.error('npm error code ENOTFOUND\\nnpm error request to https://registry.npmjs.org/kokoro-js failed\\nnpm error A complete log of this run'); process.exitCode = 1;");
  await status('POST');
  const { problem, speech } = await finished();
  broken.remove();
  assert.equal(speech, false);
  assert.equal(problem!.message, 'The install stopped: request to https://registry.npmjs.org/kokoro-js failed');
  assert.match(problem!.hint, /internet connection/);

  const other = standIn('npm', "console.error('npm error code 1\\nnpm error path C:/voice/node_modules/sharp\\nnpm error command failed\\nnpm error command sh -c node install\\nnpm error Something else is wrong'); process.exitCode = 1;");
  await status('POST');
  assert.deepEqual((await finished()).problem, { message: 'The install stopped: Something else is wrong', hint: 'Try again. It continues from what is already there.' });
  other.remove();

  const npm = standIn('npm', NPM);
  try { assert.equal((await status('POST')).problem, undefined); assert.equal((await finished()).speech, true); } finally { npm.remove(); }
});

test('cancel stops it without an error', async () => {
  const slow = standIn('npm', "require('node:fs').writeFileSync('started.txt', ''); setTimeout(() => {}, 60_000);");
  try {
    await status('POST');
    while (!existsSync(join(home, 'voice', 'started.txt'))) await sleep(20);
    assert.deepEqual(await status('DELETE'), { speech: false, transcribe: false, loading: false });
    await sleep(100);
    assert.equal((await status()).problem, undefined);
  } finally { slow.remove(); }
});

test('only the person at the computer can install something on it', async () => {
  const far = { 'x-forwarded-for': '100.64.0.9' };
  assert.notEqual((await call('/api/voice/install', { method: 'POST', headers: far })).status, 200);
  assert.equal((await status()).install, undefined);
});
