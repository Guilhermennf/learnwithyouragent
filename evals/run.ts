// How good is the feedback? 20 invented talks with mistakes we planted, sent to a real agent, and counted by code.
//   npm run eval                          count the saved answers again, without asking anybody
//   npm run eval -- claude                ask this agent about the talks that have no saved answer yet
//   npm run eval -- claude --fresh        ask it about all of them again: 20 requests of your plan
//   npm run eval -- claude --simple       the same talks with only "Correct my English", to compare
//   npm run eval -- claude --talks=rag    try a change on some talks. Nothing is saved
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import type { Adapter } from '../src/core/agents.ts';
import { FeedbackSchema, type Feedback } from '../src/shared/schema.ts';
import { LooseFeedback, report, words, type Answer, type Reply, type Run, type Talk } from './score.ts';

process.env.LEARNWITHYOURAGENT_HOME = mkdtempSync(join(tmpdir(), 'learnwithyouragent-eval-')); // never the learner's own folder
const { agents } = await import('../src/core/agents.ts');
const { coach, feedbackPrompt } = await import('../src/core/prompts.ts');
const { checkFeedback } = await import('../src/core/talks.ts');
const { programs } = await import('../src/server/agent/programs.ts');
const { ensureFolders } = await import('../src/server/paths.ts');
const { openFile } = await import('../src/server/sqlite.ts');
const { SAMPLE_PROFILE } = await import('../src/shared/sample.ts');

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const talks: Talk[] = JSON.parse(readFileSync(here('talks.json'), 'utf8')), args = process.argv.slice(2);
const only = args.find(a => a.startsWith('--talks='))?.slice(8).split(','), chosen = only ? talks.filter(t => only.includes(t.id)) : talks;

/** What the app sends, and what most people type. Same talk, same model, same shape of the answer. */
const WAYS = {
  app: { schema: FeedbackSchema as z.ZodType<Answer>, system: coach(SAMPLE_PROFILE), prompt: (t: Talk) => {
    const wpm = 85, seconds = words(t.said).length / wpm * 60;
    return feedbackPrompt(SAMPLE_PROFILE, { mode: 'talk', prompt: t.task, transcript: t.said, seconds, wpm, pauses: 3, round: 1 });
  } },
  simple: { schema: LooseFeedback, system: 'You are a helpful assistant.', prompt: (t: Talk) => `Correct my English.\n\n${t.said}` },
};

async function ask(adapter: Adapter, way: keyof typeof WAYS, talk: Talk): Promise<Reply & { model: string } | null> {
  const db = openFile(':memory:'), { schema, system, prompt } = WAYS[way];
  let answer: Answer | null = null;
  try {
    ({ data: answer } = await agents(db, () => [adapter]).ask({ signal: new AbortController().signal, agent: () => {}, paste: () => Promise.reject(new Error('Nobody is here to paste.')) }, 'feedback', schema, system, prompt(talk)));
  } catch (e) { console.error(`  ${talk.id}: ${(e as Error).message}`); }
  // The same log that the app keeps. It holds the numbers, also when the answer was not usable.
  const [log] = db.all<{ result: string; model: string; tries: number; seconds: number; tokens_in: number | null; tokens_out: number | null }>('SELECT * FROM agent_log');
  if (log.result === 'failed') return null; // no connection, or a limit was reached: nothing to judge, so the next run asks again
  if (answer && way === 'app') answer = checkFeedback(answer as Feedback, { transcript: talk.said, mode: 'talk' }); // as in the app
  return { answer, model: log.model, tries: log.tries, seconds: Math.round(log.seconds * 10) / 10, tokens: log.tokens_in === null ? null : log.tokens_in + log.tokens_out! };
}

async function collect(adapter: Adapter, way: keyof typeof WAYS) {
  const file = here(`answers/${adapter.id}${way === 'app' ? '' : '-simple'}.json`);
  const run: Run = existsSync(file) && !only && !args.includes('--fresh') ? JSON.parse(readFileSync(file, 'utf8')) : { agent: adapter.label, note: way === 'app' ? '' : 'only “Correct my English”', model: '', date: new Date().toISOString().slice(0, 10), replies: {} };
  const todo = chosen.filter(t => !run.replies[t.id]);
  console.log(`${adapter.label}: ${todo.length} talks to ask about`);
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let t = todo.shift(); t; t = todo.shift()) {
      const got = await ask(adapter, way, t);
      if (!got) continue;
      const { model, ...reply } = got;
      run.model ||= model; run.replies[t.id] = reply;
      if (!only) writeFileSync(file, `${JSON.stringify(run, null, 1)}\n`); // after every answer, so a stop costs nothing
      console.log(`  ${t.id}: ${reply.seconds} s`);
      if (only) for (const f of reply.answer?.fixes ?? []) console.log(`    “${f.said}” → “${f.better}” (${f.why})`);
    }
  }));
  return run;
}

const tried: Run[] = [];
ensureFolders();
for (const id of args.filter(a => !a.startsWith('--'))) {
  const p = programs.find(x => x.id === id), status = await p?.status();
  if (!p || status?.state !== 'ready') { console.error(p ? `${p.label}: ${status!.detail}` : `Known agents: ${programs.map(x => x.id).join(', ')}`); process.exit(1); }
  tried.push(await collect({ ...p, status: async () => status }, args.includes('--simple') ? 'simple' : 'app')); // one look at the status is enough for 20 requests
}

const saved = ['claude', 'codex', 'claude-simple', 'claude-first'].map(name => here(`answers/${name}.json`)).filter(f => existsSync(f)).map(f => JSON.parse(readFileSync(f, 'utf8')) as Run);
const { table, details } = report(chosen, only ? tried : saved);
if (!only) writeFileSync(here('results.md'), `<!-- Written by "npm run eval". Change the talks or the instructions, not this file. -->\n# Results\n\n${table}\n\n${details}\n`);
console.log(`\n${table}\n\n${only ? details : 'Every miss is listed in evals/results.md'}`);
