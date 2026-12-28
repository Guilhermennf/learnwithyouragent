// The learner's own agent on this computer. The app starts the official program that is already installed and signed in,
// so the learner uses the plan they already pay for. The password and the sign-in stay between them and that program.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Adapter, AgentRequest, Answer } from '../../core/agents.ts';
import { HintError, type JobContext } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';
import type { AgentStatus, Limit } from '../../shared/schema.ts';
import { findBin, type Bin } from '../bin.ts';
import { paths } from '../paths.ts';
import { planLimit, slow } from './service.ts';
import { openWindow } from './terminal.ts';

type Program = {
  id: string; label: string; command: string; /** what the program itself calls signing in */ signIn: string[]; help: string;
  /** the official installer. It asks nothing and needs no administrator */ install?: () => string[];
  signedIn: (bin: Bin) => Promise<boolean>;
  ask: (bin: Bin, request: AgentRequest) => Promise<Answer>;
  limits: (bin: Bin) => Promise<Limit[]>;
};

const TIMEOUT = 240_000, HOURS_5 = 300, WEEK = 7 * 24 * 60; // the last two in minutes

/* ---------- processes ---------- */

/** Agents get a clean environment: no session variables from another agent that may have started this app. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE(?!_CONFIG_DIR$)|CODEX_(?!HOME|API_KEY)|ANTHROPIC_(?!API_KEY))/i.test(k)));

type Ways = { signal?: AbortSignal; timeout?: number; /** for a program that waits for more: true once it said enough */ enough?: (out: string) => boolean };
function exec(bin: Bin, args: string[], input = '', { signal, timeout = TIMEOUT, enough }: Ways = {}) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(bin.file, [...bin.prefix, ...args], { cwd: paths.agent, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    const stop = () => child.kill();
    const timer = setTimeout(() => { stop(); reject(slow()); }, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', d => { out += d; if (enough?.(out)) { child.stdin.end(); setTimeout(stop, 3000).unref(); } });
    child.stderr.setEncoding('utf8').on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code, out, err }); });
    child.stdin.on('error', () => {}); // the process may exit before it reads everything
    child.stdin.write(input);
    if (!enough) child.stdin.end();
  });
}

/* ---------- the two programs ---------- */

/** Both programs can write one JSON object per line for everything they do. */
const events = (out: string): any[] => out.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
const PLAN_LIMIT = /(hit|reached) your .{0,30}limit|usage limit reached/i;

/** Claude Code writes a time the way people say it: "Dec 31, 5pm", or only "3:20pm". */
function moment(said: string): number | null {
  const [, day, hour, minute = '00', half] = said.match(/^(?:([A-Z][a-z]{2} \d{1,2})(?:, | at ))?(\d{1,2})(?::(\d\d))?(am|pm)/) ?? [];
  if (!hour) return null;
  const now = new Date(), DAY = 86_400_000, on = (year: number) => Date.parse(`${day ?? now.toDateString().slice(4, 10)} ${year} ${hour}:${minute} ${half}`), at = on(now.getFullYear());
  return day ? (at > now.getTime() - DAY ? at : on(now.getFullYear() + 1)) : at > now.getTime() ? at : at + DAY; // in December, "Jan 2" is next year
}

const signedOut = (a: Program) => new HintError(t('{program} is signed out.', { program: a.label }), t('Sign in, and this continues where it stopped.'), a.id);

const claude: Program = {
  id: 'claude', label: 'Claude Code', command: 'claude', signIn: ['auth', 'login'], help: 'https://code.claude.com/docs/en/setup',
  install: () => (process.platform === 'win32' ? ['powershell.exe', '-NoProfile', '-Command', 'irm https://claude.ai/install.ps1 | iex'] : ['bash', '-c', 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash']),
  signedIn: async bin => { try { return JSON.parse((await exec(bin, ['auth', 'status'], '', { timeout: 15_000 })).out).loggedIn === true; } catch { return false; } },
  ask: async (bin, { system, prompt, schema, model, quick, signal }) => {
    const { out, err } = await exec(bin, [
      '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--system-prompt', system,
      '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', ...(quick ? ['--effort', 'low'] : []), ...(model ? ['--model', model] : []),
    ], prompt, { signal });
    let reply: { is_error?: boolean; result?: string; structured_output?: unknown; usage?: Record<string, unknown>; modelUsage?: Record<string, { outputTokens: number }> };
    try { reply = JSON.parse(out); } catch { throw new Error(t('{program} stopped: {problem}', { program: claude.label, problem: (err || out).trim().slice(0, 300) || '?' })); }
    if (/not logged in|\/login/i.test(reply.result ?? '')) throw signedOut(claude);
    if (reply.is_error && PLAN_LIMIT.test(reply.result ?? '')) throw planLimit(claude.label);
    if (reply.is_error) throw new Error(`Claude Code: ${reply.result?.slice(0, 300) ?? 'unknown error'}`);
    const used = (name: string) => Number(reply.usage?.[name] ?? 0);
    return {
      answer: reply.structured_output ?? reply.result,
      model: Object.entries(reply.modelUsage ?? {}).sort((a, b) => b[1].outputTokens - a[1].outputTokens)[0]?.[0], // a small model may help on the side
      tokens: reply.usage && { in: used('input_tokens') + used('cache_creation_input_tokens') + used('cache_read_input_tokens'), out: used('output_tokens') },
    };
  },
  /** "/usage" is a command of the program itself: it asks Anthropic for the numbers, and no model answers. https://code.claude.com/docs/en/commands */
  limits: async bin => {
    if (answersItself) return [];
    const said = events((await exec(bin, ['-p', '/usage', '--output-format', 'stream-json', '--verbose', '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence'], '', { timeout: 30_000 })).out);
    const end = said.findLast(m => m.type === 'result'), report = said.findLast(m => m.usage_report)?.usage_report.rate_limits?.limits;
    answersItself = end?.usage?.output_tokens > 0;
    if (Array.isArray(report)) return report.map(r => ({ used: r.percent, minutes: r.group === 'session' ? HOURS_5 : r.group === 'weekly' ? WEEK : null, resets: r.resets_at ? Date.parse(r.resets_at) : null, only: r.scope?.model?.display_name ?? r.scope?.surface?.display_name }));
    // Older versions only write it as text: "Current week (all models): 59% used · resets Dec 31, 5pm (America/Sao_Paulo)"
    return [...String(end?.result ?? '').matchAll(/^Current (session|week)(?: \((.+?)(?: only)?\))?: (\d+)% used(?: · resets (.+))?$/gm)]
      .map(([, name, models, used, resets]) => ({ used: Number(used), minutes: name === 'session' ? HOURS_5 : WEEK, resets: moment(resets ?? ''), only: models === 'all models' ? undefined : models }));
  },
};
/** A version that does not know "/usage" could hand the word to its model, and that costs tokens. Then it is not asked again. */
let answersItself = false;

/** Its error messages can hold the whole answer of the service, as JSON inside JSON. */
const problemOf = (out: string): string => { const said = events(out).findLast(e => e.type === 'turn.failed')?.error?.message ?? ''; try { return JSON.parse(said).error.message; } catch { return said; } };

const OFF = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'image_generation', 'browser_use', 'in_app_browser'].flatMap(f => ['--disable', f]);

const codex: Program = {
  id: 'codex', label: 'Codex', command: 'codex', signIn: ['login'], help: 'https://learn.chatgpt.com/docs/codex/cli',
  signedIn: async bin => { const r = await exec(bin, ['login', 'status'], '', { timeout: 15_000 }); return r.code === 0 && !/not logged in/i.test(r.out + r.err); },
  ask: async (bin, { system, prompt, schema, model, quick, signal }) => {
    const dir = mkdtempSync(join(tmpdir(), 'learnwithyouragent-agent-'));
    try {
      const schemaFile = join(dir, 'schema.json'), answerFile = join(dir, 'answer.json');
      writeFileSync(schemaFile, JSON.stringify(schema));
      const { code, out, err } = await exec(bin, [
        'exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-c', 'web_search="disabled"', ...(quick ? ['-c', 'model_reasoning_effort="low"'] : []), ...OFF,
        '--output-schema', schemaFile, '-o', answerFile, ...(model ? ['-m', model] : []), '-',
      ], `${system}\n\n${prompt}`, { signal });
      if (!existsSync(answerFile)) {
        if (/not logged in|401 unauthorized|codex login/i.test(err + out)) throw signedOut(codex);
        const problem = (problemOf(out) || err || out).trim();
        throw PLAN_LIMIT.test(problem) ? planLimit(codex.label) : new Error(t('{program} stopped: {problem}', { program: codex.label, problem: problem.slice(-300) || `code ${code}` }));
      }
      const usage = events(out).findLast(e => e.type === 'turn.completed')?.usage;
      return { answer: readFileSync(answerFile, 'utf8'), tokens: usage && { in: usage.input_tokens, out: usage.output_tokens } };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
  /** Codex tells it only in a conversation: the app says who it is, and then it may ask. https://learn.chatgpt.com/docs/app-server */
  limits: async bin => {
    const lines = [{ method: 'initialize', id: 1, params: { clientInfo: { name: 'learnwithyouragent', title: 'Learn With Your Agent', version: '1' } } }, { method: 'initialized' }, { method: 'account/rateLimits/read', id: 2 }];
    const answer = (out: string) => events(out).find(m => m.id === 2), { out } = await exec(bin, ['app-server', ...OFF], lines.map(l => `${JSON.stringify(l)}\n`).join(''), { timeout: 30_000, enough: said => !!answer(said) });
    const { primary, secondary } = answer(out)?.result?.rateLimits ?? {};
    return [primary, secondary].flatMap(l => (l ? [{ used: l.usedPercent, minutes: l.windowDurationMins ?? null, resets: l.resetsAt ? l.resetsAt * 1000 : null }] : []));
  },
};

const PROGRAMS = [claude, codex];

export const programs = PROGRAMS.map((p): Adapter => ({
  id: p.id, label: p.label,
  status: async () => {
    const bin = findBin(p.command), is = { id: p.id, label: p.label };
    if (!bin) return { ...is, state: 'missing', detail: t('Not installed on this computer.'), help: p.help, install: !!p.install };
    return await p.signedIn(bin).catch(() => false) ? { ...is, state: 'ready', detail: t('Installed and signed in.') } : { ...is, state: 'signed-out', detail: t('Installed, but signed out.') };
  },
  ask: request => {
    const bin = findBin(p.command);
    if (!bin) throw new HintError(t('{program} is not installed.', { program: p.label }), t('Choose another AI in Settings.'));
    return p.ask(bin, request);
  },
  limits: async () => { const bin = findBin(p.command); return bin ? p.limits(bin) : []; },
}));

/* ---------- installing and signing in ---------- */

/** Runs the official installer in a window on this computer, and then the sign-in. The window closes by itself when it worked. */
export async function install(ctx: JobContext, id: string, refresh: () => Promise<AgentStatus[]>, open = openWindow, pause?: number): Promise<AgentStatus> {
  const a = PROGRAMS.find(x => x.id === id), command = a?.install?.();
  if (!a || !command) throw new HintError(t('{program} is not installed.', { program: a?.label ?? id }), t('Install it, then press "Check again".'));
  const alone = t('Try again, or follow the steps on {page} and press "Check again".', { page: a.help });
  const window = await open(t('Install {program}', { program: a.label }), command, cleanEnv());
  if (!window) throw new HintError(t('No window could be opened on this computer.'), alone);
  await Promise.race([window.closed, sleep(30 * 60_000, undefined, { signal: ctx.signal, ref: false })]);
  if (!findBin(a.command)) throw new HintError(t('The window closed, and {program} is not installed yet.', { program: a.label }), alone);
  return signIn(ctx, id, refresh, open, pause);
}

/**
 * Opens the program's own sign-in in a window on this computer and waits until the program says it worked.
 * Signing in happens between the learner, that window and their browser. Nothing of it reaches this app.
 */
export async function signIn(ctx: JobContext, id: string, refresh: () => Promise<AgentStatus[]>, open = openWindow, pause = 2000): Promise<AgentStatus> {
  const a = PROGRAMS.find(x => x.id === id), bin = a && findBin(a.command);
  if (!a || !bin) throw new HintError(t('{program} is not installed.', { program: a?.label ?? id }), t('Install it, then press "Check again".'));
  const alone = t('Try again, or type "{command}" in a terminal and press "Check again".', { command: [a.command, ...a.signIn].join(' ') });
  const already = await a.signedIn(bin).catch(() => false), window = await open(t('Sign in to {program}', { program: a.label }), [bin.file, ...bin.prefix, ...a.signIn], cleanEnv());
  if (!window) throw new HintError(t('No window could be opened on this computer.'), alone);
  for (const until = Date.now() + 15 * 60_000; Date.now() < until;) {
    const closed = await Promise.race([window.closed.then(() => true), sleep(pause, false, { signal: ctx.signal })]);
    // An expired sign-in can still call itself signed in. Then only the end of the window says that it was renewed.
    if ((closed || !already) && await a.signedIn(bin).catch(() => false)) return (await refresh()).find(x => x.id === id)!;
    if (closed) throw new HintError(t('The window closed, and {program} is still signed out.', { program: a.label }), alone);
  }
  throw new HintError(t('That took longer than 15 minutes.'), alone);
}
