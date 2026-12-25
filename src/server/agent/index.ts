// Bring your own agent. The app starts the official CLI that is already installed and signed in on this
// computer. It never asks for, reads or stores a password, token or API key.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { AgentStatus } from '../../shared/schema.ts';
import { findBin, type Bin } from '../bin.ts';
import type { DB } from '../db.ts';
import { HintError, type JobContext } from '../jobs.ts';
import { paths } from '../paths.ts';
import { openWindow } from './terminal.ts';

type Request = { system: string; prompt: string; schema: object; model: string; signal: AbortSignal };
type Adapter = {
  id: string; label: string; command: string; /** what the program itself calls signing in */ signIn: string[]; help: string;
  signedIn: (bin: Bin) => Promise<boolean>;
  ask: (bin: Bin, req: Request) => Promise<unknown>;
};

const TIMEOUT = 240_000;

/* ---------- processes ---------- */

/** Agents get a clean environment: no session variables from another agent that may have started this app. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE(?!_CONFIG_DIR$)|CODEX_(?!HOME|API_KEY)|ANTHROPIC_(?!API_KEY))/i.test(k)));

function exec(bin: Bin, args: string[], input: string, signal?: AbortSignal, timeout = TIMEOUT) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(bin.file, [...bin.prefix, ...args], { cwd: paths.agent, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    const stop = () => child.kill();
    const timer = setTimeout(() => { stop(); reject(new HintError('Your agent took too long to answer.', 'Try again, or pick a faster model in Settings.')); }, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code, out, err }); });
    child.stdin.on('error', () => {}); // the process may exit before it reads everything
    child.stdin.end(input);
  });
}

/* ---------- adapters ---------- */

const signedOut = (a: Adapter) => new HintError(`${a.label} is signed out.`, 'Sign in, and this continues where it stopped.', a.id);

const claude: Adapter = {
  id: 'claude', label: 'Claude Code', command: 'claude', signIn: ['auth', 'login'], help: 'https://code.claude.com/docs/en/setup',
  signedIn: async bin => { try { return JSON.parse((await exec(bin, ['auth', 'status'], '', undefined, 15_000)).out).loggedIn === true; } catch { return false; } },
  ask: async (bin, { system, prompt, schema, model, signal }) => {
    const { out, err } = await exec(bin, [
      '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--system-prompt', system,
      '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', ...(model ? ['--model', model] : []),
    ], prompt, signal);
    let reply: { is_error?: boolean; result?: string; structured_output?: unknown };
    try { reply = JSON.parse(out); } catch { throw new Error(`Claude Code stopped: ${(err || out).trim().slice(0, 300) || 'no output'}`); }
    if (/not logged in|\/login/i.test(reply.result ?? '')) throw signedOut(claude);
    if (reply.is_error) throw new Error(`Claude Code: ${reply.result?.slice(0, 300) ?? 'unknown error'}`);
    return reply.structured_output ?? reply.result;
  },
};

const codex: Adapter = {
  id: 'codex', label: 'Codex', command: 'codex', signIn: ['login'], help: 'https://learn.chatgpt.com/docs/codex/cli',
  signedIn: async bin => { const r = await exec(bin, ['login', 'status'], '', undefined, 15_000); return r.code === 0 && !/not logged in/i.test(r.out + r.err); },
  ask: async (bin, { system, prompt, schema, model, signal }) => {
    const dir = mkdtempSync(join(tmpdir(), 'learnwithyouragent-agent-'));
    try {
      const schemaFile = join(dir, 'schema.json'), answerFile = join(dir, 'answer.json');
      writeFileSync(schemaFile, JSON.stringify(schema));
      const off = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'image_generation', 'browser_use', 'in_app_browser'].flatMap(f => ['--disable', f]);
      const { code, out, err } = await exec(bin, [
        'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-c', 'web_search="disabled"', ...off,
        '--output-schema', schemaFile, '-o', answerFile, ...(model ? ['-m', model] : []), '-',
      ], `${system}\n\n${prompt}`, signal);
      if (!existsSync(answerFile)) {
        if (/not logged in|401 unauthorized|codex login/i.test(err + out)) throw signedOut(codex);
        throw new Error(`Codex stopped (code ${code}): ${(err || out).trim().slice(-300)}`);
      }
      return readFileSync(answerFile, 'utf8');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
};

const ADAPTERS = [claude, codex];
export const MANUAL: AgentStatus = { id: 'manual', label: 'Any chatbot (copy and paste)', state: 'ready', detail: 'Copy the request, paste the answer back.' };

/* ---------- asking ---------- */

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

export function agents(db: DB) {
  let cache: { at: number; list: AgentStatus[] } | null = null, checking: Promise<AgentStatus[]> | null = null;

  const look = async () => {
    const found = await Promise.all(ADAPTERS.map(async (a): Promise<AgentStatus> => {
      const bin = findBin(a.command);
      if (!bin) return { id: a.id, label: a.label, state: 'missing', detail: 'Not installed on this computer.', help: a.help };
      return await a.signedIn(bin).catch(() => false)
        ? { id: a.id, label: a.label, state: 'ready', detail: 'Installed and signed in.' }
        : { id: a.id, label: a.label, state: 'signed-out', detail: 'Installed, but signed out.' };
    }));
    cache = { at: Date.now(), list: [...found, MANUAL] };
    return cache.list;
  };
  const check = () => (checking ??= look().finally(() => { checking = null; }));
  /** Asking every agent whether it is signed in takes about a second. Screens get the last answer at once while a new one is on its way. */
  const list = async (fresh = false): Promise<AgentStatus[]> => {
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
    const adapter = ADAPTERS.find(a => a.id === chosen.id), bin = adapter && findBin(adapter.command);
    if (adapter && !bin) throw new HintError(`${adapter.label} is not installed.`, 'Choose another agent in Settings.');
    const once = async (extra: string) => parseAnswer(adapter && bin
      ? await adapter.ask(bin, { system, prompt: prompt + extra, schema: json, model: db.settings.get().model, signal: ctx.signal })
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

  /**
   * Opens the program's own sign-in in a window on this computer and waits until the program says it worked.
   * Signing in happens between the learner, that window and their browser. Nothing of it reaches this app.
   */
  const signIn = async (ctx: JobContext, id: string, open = openWindow, pause = 2000): Promise<AgentStatus> => {
    const a = ADAPTERS.find(x => x.id === id), bin = a && findBin(a.command);
    if (!a || !bin) throw new HintError(`${a?.label ?? 'This agent'} is not installed.`, 'Install it, then press "Check again".');
    const alone = `Try again, or type "${a.command} ${a.signIn.join(' ')}" in a terminal and press "Check again".`;
    const already = await a.signedIn(bin).catch(() => false), window = await open(`Sign in to ${a.label}`, [bin.file, ...bin.prefix, ...a.signIn], cleanEnv());
    if (!window) throw new HintError('No window could be opened on this computer.', alone);
    for (const until = Date.now() + 15 * 60_000; Date.now() < until;) {
      const closed = await Promise.race([window.closed.then(() => true), sleep(pause, false, { signal: ctx.signal })]);
      // An expired sign-in can still call itself signed in. Then only the end of the window says that it was renewed.
      if ((closed || !already) && await a.signedIn(bin).catch(() => false)) return (await check()).find(x => x.id === id)!;
      if (closed) throw new HintError(`The window closed, and ${a.label} is still signed out.`, alone);
    }
    throw new HintError('That took longer than 15 minutes.', alone);
  };

  return { list, current, ask, signIn };
}
export type Agents = ReturnType<typeof agents>;
