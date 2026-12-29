// Bring your own agent. Every AI answer in this app goes through `ask` below: it checks the answer against a schema,
// says what was wrong and asks again. How an agent is reached is somebody else's job, see Adapter.
import { z } from 'zod';
import { locale, t } from '../shared/i18n.ts';
import type { AgentJob, AgentStatus, AgentUse, Count, Limit, Usage } from '../shared/schema.ts';
import type { DB } from './db.ts';
import { HintError, type JobContext } from './jobs.ts';

const DAY = 86_400_000;
/** Asking for the limits costs no tokens, but it starts a program for a few seconds. */
const SOON = 60_000, LATER = 10 * SOON;
type Result = 'ok' | /** two answers that the app could not read */ 'unreadable' | 'failed' | 'cancelled';
type LogRow = { at: number; job: AgentJob; agent: string; model: string; tries: number; seconds: number; tokens_in: number | null; tokens_out: number | null; result: Result };

/** The learner waits for these. With less thinking, feedback took 12 seconds and not 54, and found the same mistakes. See evals/. */
const QUICK: AgentJob[] = ['feedback', 'roleplay', 'cards', 'videos', 'chat'];

export type AgentRequest = { /** a small job that needs little thinking */ quick: boolean; system: string; prompt: string; schema: object; model: string; signal: AbortSignal };
/** Not every agent says which model answered, or how many tokens that took. */
export type Answer = { answer: unknown; model?: string; tokens?: { in: number; out: number } };
/** One way to reach an AI: a program on this computer, or a service that the learner connected. */
export type Adapter = {
  id: string; label: string; status: () => Promise<AgentStatus>; ask: (request: AgentRequest) => Promise<Answer>;
  /** What is gone of the learner's plan, for this model or, with '', for the usual one. Not every service tells it. */
  limits?: (model: string) => Promise<Limit[]>;
};

/** Always there, and free: the learner carries the request to any chatbot and brings the answer back. */
export const manual = (): AgentStatus => ({ id: 'manual', label: t('Any chatbot (copy and paste)'), state: 'ready', detail: t('Works with every free chatbot, but you copy each prompt and answer yourself.') });

/** What a program or a service says can change with its next version. Only numbers that make sense get through. */
const sound = (limits: Limit[]): Limit[] => limits.filter(l => Number.isFinite(l.used)).map(l => ({ ...l, used: Math.min(100, Math.max(0, l.used)), resets: l.resets || null }));

/** Chatbots like to wrap JSON in prose or code fences. */
export function parseAnswer(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const candidates = [raw, raw.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)];
  for (const text of candidates) if (text) try { return JSON.parse(text); } catch { /* try the next shape */ }
  throw new Error('The answer was not valid JSON.');
}

/** Length limits differ between agents, so they only see structure. Our own check still applies the limits. */
export function agentSchema(schema: z.ZodType) {
  const drop = new Set(['$schema', 'maxLength', 'minLength', 'minimum', 'maximum', 'maxItems', 'minItems', 'default']);
  const walk = (v: unknown): unknown => Array.isArray(v) ? v.map(walk) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter(([k]) => !drop.has(k)).map(([k, x]) => [k, walk(x)])) : v;
  return walk(z.toJSONSchema(schema)) as object;
}

/** `adapters` is asked every time, because the learner can connect and disconnect services while the app runs. */
export function agents(db: DB, adapters: () => Adapter[]) {
  let cache: { at: number; language: string; list: AgentStatus[] } | null = null, checking: Promise<AgentStatus[]> | null = null, requested = 0;
  /** what each agent said about its limits, and the questions that wait for an answer */
  const told = new Map<string, { at: number; limits: Limit[] }>(), asking = new Map<string, Promise<void>>();

  const look = async () => {
    const language = locale();
    cache = { at: Date.now(), language, list: [...await Promise.all(adapters().map(a => a.status())), manual()] };
    return cache.list;
  };
  const check = () => (checking ??= look().finally(() => { checking = null; }));
  /** Asking every agent whether it is signed in takes about a second. Screens get the last answer at once while a new one is on its way. */
  const list = async (fresh = false): Promise<AgentStatus[]> => {
    if (fresh) { told.clear(); await checking?.catch(() => {}); } // maybe another account now. A check that already runs may have started before the change we want to see
    if (fresh || cache?.language !== locale()) return check();
    if (Date.now() - cache.at > 60_000) void check().catch(() => {});
    return cache.list;
  };

  /** The agent chosen in Settings, or the first one that is ready. */
  const current = async (): Promise<AgentStatus> => {
    const all = await list(), wanted = db.settings.get().agent;
    return all.find(a => a.id === wanted) ?? all.find(a => a.state === 'ready')!;
  };

  const ask = async <T>(ctx: JobContext, job: AgentJob, schema: z.ZodType<T>, system: string, prompt: string): Promise<{ data: T; by: string }> => {
    const chosen = await current(), json = agentSchema(schema), started = Date.now();
    ctx.agent(chosen.label);
    const adapter = adapters().find(a => a.id === chosen.id);
    let tries = 0, model = db.settings.get().model, tokens: Answer['tokens'], problem = '';
    const once = async () => {
      tries++;
      if (!adapter) return parseAnswer(await ctx.paste(`${system}\n\n${prompt}${problem}\n\nAnswer with one JSON object that matches this JSON Schema, and nothing else:\n${JSON.stringify(json)}`,
        problem ? t('The app could not read that answer. This new prompt tells your chatbot what to fix: copy it, send it in the same chat, and paste the next answer.') : undefined));
      const reply = await adapter.ask({ system, prompt: prompt + problem, schema: json, model, quick: QUICK.includes(job), signal: ctx.signal });
      model = reply.model ?? model;
      if (reply.tokens) tokens = { in: (tokens?.in ?? 0) + reply.tokens.in, out: (tokens?.out ?? 0) + reply.tokens.out };
      return parseAnswer(reply.answer);
    };
    const note = (result: Result) => {
      if (!adapter) return; // with copy and paste, the time is the learner's own
      requested = Date.now();
      db.run('INSERT INTO agent_log (at, job, agent, model, tries, seconds, tokens_in, tokens_out, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', started, job, chosen.label, model, tries, (Date.now() - started) / 1000, tokens?.in ?? null, tokens?.out ?? null, result);
      db.run('DELETE FROM agent_log WHERE at < ?', started - 90 * DAY);
    };

    while (tries < (adapter ? 2 : 4)) { // a person can also paste the wrong thing by accident
      try {
        const parsed = schema.safeParse(await once());
        if (parsed.success) { note('ok'); return { data: parsed.data, by: chosen.id }; }
        problem = `\n\nYour last answer did not fit. Fix this and answer again:\n${z.prettifyError(parsed.error).slice(0, 1200)}`;
      } catch (e) {
        if (ctx.signal.aborted || e instanceof HintError || !/JSON/.test((e as Error).message)) { note(ctx.signal.aborted ? 'cancelled' : 'failed'); throw e; }
        problem = '\n\nYour last answer was not valid JSON. Answer again with the JSON object only.';
      }
    }
    note('unreadable');
    throw new HintError(t('Your AI answered in a shape the app could not read.'), t('Try again, or pick another model in Settings.'));
  };

  /** What the agents did lately, one line for each kind of request. */
  const used = (days = 30): AgentUse[] => {
    const rows = db.all<LogRow>('SELECT * FROM agent_log WHERE at > ? AND result != ? ORDER BY at DESC, rowid DESC', Date.now() - days * DAY, 'cancelled'), groups = Map.groupBy(rows, r => `${r.job}|${r.agent}`);
    const middle = (numbers: number[]) => numbers.sort((a, b) => a - b)[numbers.length >> 1];
    return [...groups.values()].map(all => {
      const good = all.filter(r => r.result === 'ok'), counted = good.filter(r => r.tokens_in !== null);
      return {
        job: all[0].job, agent: all[0].agent, model: all[0].model, requests: all.length, good: good.length, first: good.filter(r => r.tries === 1).length,
        seconds: middle((good.length ? good : all).map(r => r.seconds)), tokens: counted.length ? middle(counted.map(r => r.tokens_in! + r.tokens_out!)) : null,
      };
    });
  };

  /** The numbers may be old a minute after a request of this app, when a limit starts again, and now and then because of what the learner does elsewhere. */
  const due = (of: string) => { const last = told.get(of); return last ? Math.max(last.at + SOON, Math.min(last.at + (requested > last.at ? SOON : LATER), ...last.limits.flatMap(l => l.resets ?? []))) : 0; };
  const usage = async (): Promise<Usage | null> => {
    const now = await current(), adapter = adapters().find(a => a.id === now.id), { model } = db.settings.get(), of = `${now.id} ${model}`;
    if (!adapter || now.state !== 'ready') return null;
    if (adapter.limits && Date.now() >= due(of)) {
      const at = Date.now(), before = told.get(of)?.limits ?? [];
      if (!asking.has(of)) asking.set(of, adapter.limits(model).then(sound).catch(() => before).then(limits => { told.set(of, { at, limits }); }).finally(() => { asking.delete(of); }));
      await asking.get(of);
    }
    const midnight = new Date().setHours(0, 0, 0, 0);
    const count = (since: number) => db.get<Count>("SELECT COUNT(*) AS requests, COALESCE(SUM(tokens_in + tokens_out), 0) AS tokens FROM agent_log WHERE agent = ? AND result != 'cancelled' AND at >= ?", now.label, since)!;
    return {
      agent: now.id, label: now.label, page: now.usage, today: count(midnight), week: count(midnight - 6 * DAY),
      limits: (told.get(of)?.limits ?? []).filter(l => !l.resets || l.resets > Date.now()), again: adapter.limits ? Math.max(1000, due(of) - Date.now()) : LATER,
    };
  };

  return { list, current, ask, used, usage };
}
export type Agents = ReturnType<typeof agents>;
