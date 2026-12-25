import { home, lesson, profile } from './home.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openFile } from '../src/server/sqlite.ts';

test('an agent can read the learner and add cards and lessons over MCP', async () => {
  const db = openFile(join(home, 'data.db'));
  db.kv.set('profile', profile); db.close();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--disable-warning=ExperimentalWarning', 'src/server/cli.ts', 'mcp'], env: { LEARNWITHYOURAGENT_HOME: home }, stderr: 'inherit' }));
  const call = async (name: string, args: Record<string, unknown> = {}) => { const r = await client.callTool({ name, arguments: args }); return JSON.parse((r.content as { text: string }[])[0].text); };
  try {
    assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(), ['add_cards', 'add_clip', 'get_learner', 'get_talks', 'list_topics', 'save_feedback', 'save_lesson']);
    assert.match((await call('get_learner')).rules, /The learner improves by speaking/);
    const text = 'Could you walk me through the change?';
    assert.deepEqual((await call('add_cards', { cards: [{ situation: 'You review code', gap: '', text, tip: '' }] })).cards, [text]);
    const saved = await call('save_lesson', { title: 'Code review', lesson });
    assert.ok((await call('list_topics')).some((t: { id: string; hasLesson: boolean }) => t.id === saved.topicId && t.hasLesson));
    assert.match((await call('save_feedback', { talkId: 'nope', feedback: { headline: 'x', worked: [], structure: '', fixes: [], improved: '', next: '' } })).error, /Unknown talkId/);
  } finally { await client.close(); }
});
