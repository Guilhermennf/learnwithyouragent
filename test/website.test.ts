// The demo of the website: the same app inside a page, with an invented learner and without an AI.
import { profile } from './home.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { mergeAll } from '../src/core/backup.ts';
import { loadPacks } from '../src/server/packs.ts';
import { voiceKey } from '../src/shared/hash.ts';
import { sampleBackup } from '../src/shared/sample.ts';
import type { AppState, Job, Talk } from '../src/shared/schema.ts';
import { demoApp } from '../src/web/local/app.ts';

const packs = loadPacks(), HEAD = { 'content-type': 'application/json' };
const open = async (more: Partial<Parameters<typeof demoApp>[0]> = {}) => {
  const app = await demoApp({ packs, ...more });
  const get = async <T>(path: string, json?: unknown, method = json ? 'POST' : 'GET') => { const r = await app.request(path, { method, headers: HEAD, body: json ? JSON.stringify(json) : undefined }); assert.ok(r.ok, `${path}: ${r.status}`); return r.json() as Promise<T>; };
  return { ...app, get };
};
const talk = { topicId: null, sessionId: null, mode: 'free', prompt: 'Hello', round: 1, seconds: 30, spoken: 20, pauses: 1, transcript: 'hello from the page' };

test('the demo shows an invented learner, and forgets everything when it closes', async () => {
  const demo = await open();
  mergeAll(demo.db, sampleBackup());
  const state = await demo.get<AppState>('/api/state');
  assert.deepEqual([state.on, state.agent!.state, !!state.plan], ['demo', 'ready', true]);
  assert.ok((await demo.get<Talk[]>('/api/talks')).length > 5);
  await demo.get('/api/profile', { ...profile, goal: 'Something else' }, 'PUT');
  assert.equal((await (await open()).get<AppState>('/api/state')).profile, null);
});

test('the demo says that it has no AI, and where to find one', async () => {
  const demo = await open();
  await demo.get('/api/profile', profile, 'PUT');
  const { id } = await demo.get<Talk>('/api/talks', talk), job = await demo.get<Job>(`/api/talks/${id}/feedback`, {});
  let now = job;
  for (let i = 0; i < 50 && now.status === 'running'; i++) { await sleep(5); now = await demo.get<Job>(`/api/jobs/${job.id}`); }
  assert.deepEqual([now.status, now.error], ['error', 'This demo has no AI behind it.']);
  assert.match(now.hint!, /your own AI/);
});

test('recorded lines of the pack play from their files, and nothing is asked from a server', async () => {
  const line = packs[0].topics[0].lesson!.scenes[0].say, url = '/packs/x/audio/y.mp3';
  const demo = await open({ audio: Promise.resolve(new Map([[await voiceKey(line, packs[0].voice), { url, marks: [] }]])) });
  assert.deepEqual(await demo.get('/api/voice/speak', { text: line }), { url, marks: [] });
  assert.deepEqual(await demo.get('/api/voice/speak', { text: 'Something new.' }), { url: null, marks: [] }, 'the browser reads this one');
  assert.equal((await demo.request('/api/topics/rag/video', { method: 'POST' })).status, 404, 'videos are for the computer');
  assert.equal((await demo.request('/api/connect/gemini', { method: 'POST', headers: HEAD, body: '{"key":"invented-key"}' })).status, 404, 'and so are keys');
  assert.equal((await demo.request('/api/settings', { method: 'PUT', headers: HEAD, body: '{"syncDir":"C:/x"}' })).status, 400);
});

test('the parts that the website shares with the computer use nothing from Node.js', () => {
  const src = new URL('../src/', import.meta.url), files = ['core', 'shared', 'web'].flatMap(part => readdirSync(new URL(part, src), { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f)).map(f => `${part}/${f.replaceAll('\\', '/')}`));
  assert.ok(files.length > 50);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, src), 'utf8'), /(from|import)\s*\(?['"](node:|(\.\.\/)+server\/)/, f);
});
