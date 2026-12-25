// The other direction: your agent opens the app. In Claude Code, Codex or any MCP client you can say
// "look at my last talk and make cards from it" and the result shows up in the app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { FeedbackSchema, LessonSchema, PhraseSchema, type Pack } from '../shared/schema.ts';
import { coach } from '../core/prompts.ts';
import { cardStore } from '../core/cards.ts';
import { clipStore, videoId } from '../core/clips.ts';
import type { DB } from '../core/db.ts';
import { planStore } from '../core/plan.ts';
import { talkStore } from '../core/talks.ts';
import { topicStore } from '../core/topics.ts';
import { recordingsFolder } from './recordings.ts';
import { lookup } from './youtube.ts';

export async function serveMcp(db: DB, packs: Pack[], version: string) {
  const topics = topicStore(db, packs), plans = planStore(db, topics), cards = cardStore(db), talks = talkStore(db, recordingsFolder), clips = clipStore(db);
  const server = new McpServer({ name: 'learnwithyouragent', version }, {
    instructions: 'Learn With Your Agent is the learner\'s speaking practice app. Call get_learner first: it returns who they are, where they are in the plan and the writing rules for lessons and cards. Cards are whole sentences to say out loud, never single words.',
  });
  const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }] });
  const read = { readOnlyHint: true }, write = { readOnlyHint: false, destructiveHint: false };

  server.registerTool('get_learner', { title: 'Get learner', description: 'Profile, plan, progress, recent corrections and the writing rules.', annotations: read }, () => {
    const p = plans.profile();
    return reply(p ? { rules: coach(p), plan: plans.current(), next: plans.next(), week: plans.week(), cards: cards.counts(), history: plans.history() } : { error: 'The learner has not finished the setup in the app yet.' });
  });
  server.registerTool('list_topics', { title: 'List topics', description: 'Topics with their ids, and whether each one already has a lesson.', annotations: read }, () =>
    reply(topics.list().map(t => ({ id: t.id, title: t.title, outcome: t.outcome, hasLesson: !!t.lesson, lessonBy: t.lessonBy }))));
  server.registerTool('get_talks', { title: 'Get talks', description: 'The latest recordings as text, with their feedback.', inputSchema: { limit: z.number().int().min(1).max(20).default(5) }, annotations: read }, ({ limit }) => reply(talks.list(limit)));
  server.registerTool('add_cards', { title: 'Add cards', description: 'Adds sentences to the review deck. A sentence that already exists is skipped.', inputSchema: { cards: z.array(PhraseSchema).min(1).max(20), topicId: z.string().optional() }, annotations: write }, a =>
    reply({ cards: a.cards.map(p => cards.fromPhrase(p, { source: 'agent', topicId: a.topicId ?? null }).back) }));
  server.registerTool('save_lesson', { title: 'Save lesson', description: 'Saves a video lesson. Pass topicId for an existing topic, or title for a new one.', inputSchema: { topicId: z.string().optional(), title: z.string().optional(), lesson: LessonSchema }, annotations: write }, a => {
    const id = a.topicId ?? topics.create({ title: a.title ?? a.lesson.title, outcome: a.lesson.outcome, source: 'agent' }).id, saved = topics.saveLesson(id, a.lesson, 'mcp');
    return reply(saved ? { topicId: saved.id, title: saved.title } : { error: 'Unknown topicId.' });
  });
  server.registerTool('add_clip', { title: 'Add clip', description: 'Adds a YouTube video of a real speaker for shadowing. The link is checked first.', inputSchema: { url: z.string(), why: z.string().max(240).default(''), focus: z.string().max(200).default(''), topicId: z.string().optional() }, annotations: write }, async a => {
    const id = videoId(a.url), info = id && await lookup(id);
    return reply(id && info ? clips.add({ videoId: id, ...info, why: a.why, focus: a.focus, topicId: a.topicId ?? null }) : { error: 'This video does not exist or cannot be embedded.' });
  });
  server.registerTool('save_feedback', { title: 'Save feedback', description: 'Stores your feedback on a talk, so the learner sees it in the app.', inputSchema: { talkId: z.string(), feedback: FeedbackSchema }, annotations: write }, a => {
    if (!talks.get(a.talkId)) return reply({ error: 'Unknown talkId.' });
    talks.setFeedback(a.talkId, a.feedback);
    return reply({ ok: true });
  });
  await server.connect(new StdioServerTransport());
}
