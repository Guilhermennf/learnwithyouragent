// Bring your own agent. Every AI answer in this app goes through `ask` below: it checks the answer against a schema,
// says what was wrong and asks again. How an agent is reached is somebody else's job, see Adapter.
import { z } from 'zod';
import type { AgentStatus } from '../shared/schema.ts';
import type { DB } from './db.ts';
import { HintError, type JobContext } from './jobs.ts';

export type AgentRequest = { system: string; prompt: string; schema: object; model: string; signal: AbortSignal };
/** One way to reach an AI: a program on this computer, or a service that the learner connected on the website. */
export type Adapter = { id: string; label: string; status: () => Promise<AgentStatus>; ask: (request: AgentRequest) => Promise<unknown> };

/** Always there, and free: the learner carries the request to any chatbot and brings the answer back. */
export const MANUAL: AgentStatus = { id: 'manual', label: 'Any chatbot (copy and paste)', state: 'ready', detail: 'Copy the request, paste the answer back.' };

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

export function agents(db: DB, adapters: Adapter[]) {
  let cache: { at: number; list: AgentStatus[] } | null = null, checking: Promise<AgentStatus[]> | null = null;

  const look = async () => {
    cache = { at: Date.now(), list: [...await Promise.all(adapters.map(a => a.status())), MANUAL] };
    return cache.list;
  };
  const check = () => (checking ??= look().finally(() => { checking = null; }));
  /** Asking every agent whether it is signed in takes about a second. Screens get the last answer at once while a new one is on its way. */
  const list = async (fresh = false): Promise<AgentStatus[]> => {
    if (fresh) await checking?.catch(() => {}); // a check that already runs may have started before the change we want to see
    if (fresh || !cache) return check();
    if (Date.now() - cache.at > 60_000) void check().catch(() => {});
    return cache.list;
  };

  /** The agent chosen in Settings, or the first one that is ready. */
  const current = async (): Promise<AgentStatus> => {
    const all = await list(), wanted = db.settings.get().agent;
    return all.find(a => a.id === wanted) ?? all.find(a => a.state === 'ready')!;
  };

  const ask = async <T>(ctx: JobContext, schema: z.ZodType<T>, system: string, prompt: string): Promise<{ data: T; by: string }> => {
    const chosen = await current(), json = agentSchema(schema);
    ctx.agent(chosen.label);
    const adapter = adapters.find(a => a.id === chosen.id);
    const once = async (extra: string) => parseAnswer(adapter
      ? await adapter.ask({ system, prompt: prompt + extra, schema: json, model: db.settings.get().model, signal: ctx.signal })
      : await ctx.paste(`${system}\n\n${prompt}${extra}\n\nAnswer with one JSON object that matches this JSON Schema, and nothing else:\n${JSON.stringify(json)}`,
        extra ? 'The app could not read that answer. This new request tells your chatbot what to fix: copy it, send it in the same chat, and paste the next answer.' : undefined));

    let problem = '';
    for (let attempt = 0; attempt < (adapter ? 2 : 4); attempt++) { // a person can also paste the wrong thing by accident
      try {
        const parsed = schema.safeParse(await once(problem));
        if (parsed.success) return { data: parsed.data, by: chosen.id };
        problem = `\n\nYour last answer did not fit. Fix this and answer again:\n${z.prettifyError(parsed.error).slice(0, 1200)}`;
      } catch (e) {
        if (ctx.signal.aborted || e instanceof HintError || !/JSON/.test((e as Error).message)) throw e;
        problem = '\n\nYour last answer was not valid JSON. Answer again with the JSON object only.';
      }
    }
    throw new HintError('Your agent answered in a shape the app could not read.', 'Try again, or pick another model in Settings.');
  };

  return { list, current, ask };
}
export type Agents = ReturnType<typeof agents>;
