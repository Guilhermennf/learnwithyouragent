// How much of the learner's AI is used up. Stand-ins answer in the shapes of the real programs, with invented numbers.
import { home, standIn } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { agents, type Adapter, type Answer } from '../src/core/agents.ts';
import { HintError } from '../src/core/jobs.ts';
import { connections } from '../src/server/agent/connections.ts';
import { programs } from '../src/server/agent/programs.ts';
import { openVault } from '../src/server/agent/vault.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile } from '../src/server/sqlite.ts';
import { TurnSchema, type Limit } from '../src/shared/schema.ts';

ensureFolders();
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, by = (id: string) => programs.find(p => p.id === id)!, signal = new AbortController().signal;
const request = { system: 's', prompt: 'p', schema: {}, model: '', quick: false, signal };
/** A time as Claude Code writes it, on the full hour. */
const written = (at: Date, day: boolean) => `${day ? `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ` : ''}${at.getHours() % 12 || 12}${at.getHours() < 12 ? 'am' : 'pm'}`;
const fullHour = (ahead: number) => new Date(new Date(Date.now() + ahead).setMinutes(0, 0, 0));
const says = (...lines: object[]) => `if (!process.argv.includes('/usage')) throw new Error('what?'); for (const line of ${JSON.stringify(lines)}) console.log(JSON.stringify(line));`;

test('Claude Code: the text of older versions becomes numbers', async () => {
  const soon = fullHour(3 * HOUR), later = fullHour(40 * DAY), result = [
    'You are currently using your subscription to power your Claude Code usage', '',
    `Current session: 29% used · resets ${written(soon, false)} (America/Sao_Paulo)`, `Current week (all models): 59% used · resets ${written(later, true)} (America/Sao_Paulo)`, 'Current week (Opus only): 4% used', '',
    'What is using your limits: 29% used by something else',
  ].join('\n');
  const claude = standIn('claude', says({ type: 'system' }, { type: 'assistant', message: { model: '<synthetic>' } }, { type: 'result', result, num_turns: 0, usage: { output_tokens: 0 } }));
  try {
    assert.deepEqual(await by('claude').limits!(''), [
      { used: 29, minutes: 300, resets: soon.getTime(), only: undefined }, { used: 59, minutes: 7 * 24 * 60, resets: later.getTime(), only: undefined }, { used: 4, minutes: 7 * 24 * 60, resets: null, only: 'Opus' },
    ]);
  } finally { claude.remove(); }
});

test('Claude Code: the report of newer versions is used as it is', async () => {
  const at = '2027-01-05T17:00:00Z', limits = [
    { kind: 'session', group: 'session', percent: 12.5, resets_at: at, scope: null, severity: 'normal', is_active: true },
    { kind: 'weekly_scoped', group: 'weekly', percent: 81, resets_at: null, scope: { model: { id: null, display_name: 'Opus' }, surface: null }, severity: 'warning', is_active: false },
  ];
  const claude = standIn('claude', says({ type: 'assistant', usage_report: { rate_limits: { limits } } }, { type: 'result', result: 'Current session: 99% used', usage: { output_tokens: 0 } }));
  try { assert.deepEqual(await by('claude').limits!(''), [{ used: 12.5, minutes: 300, resets: Date.parse(at), only: undefined }, { used: 81, minutes: 10_080, resets: null, only: 'Opus' }]); } finally { claude.remove(); }

  const key = standIn('claude', says({ type: 'assistant', usage_report: { rate_limits: null } }, { type: 'result', result: 'You are using an API key.', usage: { output_tokens: 0 } }));
  try { assert.deepEqual(await by('claude').limits!(''), [], 'whoever pays for each request has no limit to show'); } finally { key.remove(); }
});

test('Codex: a short conversation, and it is over after the answer', async () => {
  const talk = (last: object) => `const heard = []; process.stdin.on('data', d => { for (const line of String(d).split('\\n')) if (line) { const m = JSON.parse(line); heard.push(m.method);
    if (m.id === 1) console.log(JSON.stringify({ id: 1, result: {} })); if (m.id === 2) console.log(JSON.stringify({ method: 'something/else' })), console.log(JSON.stringify({ id: 2, ...${JSON.stringify(last)} })); } });
  process.stdin.on('end', () => process.exit(heard.join() === 'initialize,initialized,account/rateLimits/read' && process.argv[2] === 'app-server' ? 0 : 1)); setTimeout(() => {}, 60000);`;
  const at = 1_800_000_000, plan = standIn('codex', talk({ result: { rateLimits: { primary: { usedPercent: 28, windowDurationMins: 300, resetsAt: at }, secondary: { usedPercent: 3, windowDurationMins: 10_080, resetsAt: null } } } })), started = Date.now();
  try { assert.deepEqual(await by('codex').limits!(''), [{ used: 28, minutes: 300, resets: at * 1000 }, { used: 3, minutes: 10_080, resets: null }]); } finally { plan.remove(); }
  assert.ok(Date.now() - started < 15_000, 'nobody waits for a program that waits for us');

  const key = standIn('codex', talk({ error: { code: -32600, message: 'chatgpt authentication required to read rate limits' } }));
  try { assert.deepEqual(await by('codex').limits!(''), []); } finally { key.remove(); }
});

test('OpenRouter: free answers of the day, or the dollars that a key may spend', async () => {
  let key: object = {};
  const send = async (url: unknown) => (String(url).endsWith('/key') ? Response.json({ data: key }) : new Response('', { status: 404 })), vault = openVault(join(home, 'usage-vault.json'));
  vault.change(saved => { saved.services = { openrouter: { key: 'invented-key' } }; });
  const limits = (model: string) => connections(4747, { vault, send }).adapters().find(a => a.id === 'openrouter')!.limits!(model), midnight = new Date().setUTCHours(24, 0, 0, 0);

  key = { limit: null, limit_remaining: null, limit_reset: null, free_model_daily_requests: { used: 12, limit: 50, remaining: 38 } };
  assert.deepEqual([await limits(''), await limits('some/model:free')], Array(2).fill([{ used: 24, minutes: 1440, resets: midnight }]));
  assert.deepEqual(await limits('some/model'), [], 'a model that costs money has nothing to do with the free answers');
  key = { limit: 20, limit_remaining: 5, limit_reset: 'monthly' };
  assert.deepEqual([await limits('some/model'), await limits('')], [[{ used: 75, minutes: 43_200, resets: null }], []]);
});

const plain = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
/** An AI of this test, and a clock that this test moves. */
function fake(limits?: Adapter['limits']) {
  const db = openFile(':memory:'), answers: (() => Promise<Answer>)[] = [], good = JSON.stringify({ say: 'Hi', done: false });
  const one: Adapter = { id: 'fake', label: 'Fake', status: async () => ({ id: 'fake', label: 'Fake', state: 'ready', detail: '', usage: 'https://example.com/usage' }), ask: () => answers.shift()!(), limits };
  const agent = agents(db, () => [one]);
  return { db, agent, ask: (tokens?: Answer['tokens']) => { answers.push(async () => ({ answer: good, tokens })); return agent.ask({ signal, agent: () => {}, paste: async () => '' }, 'roleplay', TurnSchema, 's', 'p'); } };
}

test('the app counts the tokens of its own requests, for the AI in use', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 20, 15) });
  const { db, agent, ask } = fake();
  await ask({ in: 100, out: 20 }); await ask(); // not every AI tells its tokens
  db.run("INSERT INTO agent_log SELECT at, job, 'Another', model, tries, seconds, 5000, 5000, result FROM agent_log");
  db.run("INSERT INTO agent_log (at, job, agent, model, tries, seconds, tokens_in, tokens_out, result) VALUES (?, 'cards', 'Fake', '', 1, 1, 7, 7, 'cancelled')", Date.now());
  t.mock.timers.tick(DAY); await ask({ in: 1000, out: 0 });
  assert.deepEqual(plain(await agent.usage()), { agent: 'fake', label: 'Fake', page: 'https://example.com/usage', limits: [], today: { requests: 1, tokens: 1000 }, week: { requests: 3, tokens: 1120 }, again: 10 * MINUTE });
  t.mock.timers.tick(6 * DAY);
  assert.deepEqual(plain([(await agent.usage())!.today, (await agent.usage())!.week]), [{ requests: 0, tokens: 0 }, { requests: 1, tokens: 1000 }]);

  const nobody = agents(openFile(':memory:'), () => []);
  assert.equal(await nobody.usage(), null, 'with copy and paste there is nothing to count');
});

test('an AI is asked for its limits when they can have changed, and not on every look', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 20, 15) });
  const start = Date.now(), told: (Limit[] | Error)[] = [];
  let asked = 0;
  const { agent, ask } = fake(async () => { asked++; const next = told.length > 1 ? told.shift()! : told[0]; if (next instanceof Error) throw next; return next; });
  const look = async () => { const { limits, again } = (await agent.usage())!; return [asked, limits.map(l => l.used).join(), again / MINUTE]; };

  told.push([{ used: 10, minutes: 300, resets: start + 8 * MINUTE }], [{ used: 20, minutes: 300, resets: start + 5 * HOUR }], [{ used: 30, minutes: 300, resets: start + 5 * HOUR }], new Error('No internet.'), [{ used: 140, minutes: 300, resets: Number.NaN }, { used: Number.NaN, minutes: null, resets: null }]);
  assert.deepEqual(await Promise.all([look(), look()]), [[1, '10', 8], [1, '10', 8]], 'two looks at the same time are one question');
  t.mock.timers.tick(7 * MINUTE); assert.deepEqual(await look(), [1, '10', 1]);
  t.mock.timers.tick(MINUTE); assert.deepEqual(await look(), [2, '20', 10], 'the limit started again');
  t.mock.timers.tick(1000); await ask(); assert.deepEqual(await look(), [2, '20', 59 / 60], 'after a request it waits a minute');
  t.mock.timers.tick(MINUTE); assert.deepEqual(await look(), [3, '30', 10]);
  t.mock.timers.tick(10 * MINUTE); assert.deepEqual(await look(), [4, '30', 10], 'the last answer stays when a question fails');
  t.mock.timers.tick(10 * MINUTE); assert.deepEqual(await look(), [5, '100', 10], 'numbers that make no sense do not reach the screen');
  await agent.list(true); assert.equal((await look())[0], 6, 'a new look at the agents can mean another account');
});

test('a plan that is used up is said in words that help', async () => {
  const help = (e: unknown) => { assert.ok(e instanceof HintError, String(e)); assert.match(e.message, /^You reached the limit of your (Claude Code|Codex) plan\.$/); assert.match(e.hint, /Wait until it starts again/); return true; };
  for (const words of ["You've hit your session limit · resets 3:45pm (America/Sao_Paulo)", "You've hit your Opus limit · resets Jan 5, 9am", 'Claude AI usage limit reached|1800000000']) {
    const claude = standIn('claude', `console.log(${JSON.stringify(JSON.stringify({ is_error: true, result: words }))}); process.exitCode = 1;`);
    try { await assert.rejects(() => by('claude').ask(request), help, words); } finally { claude.remove(); }
  }
  const codex = standIn('codex', `console.log(${JSON.stringify(JSON.stringify({ type: 'turn.failed', error: { message: "You've hit your usage limit. Upgrade to Plus to continue using Codex, or try again at Jan 12th, 2027 9:51 PM." } }))}); process.exitCode = 1;`);
  try { await assert.rejects(() => by('codex').ask(request), help); } finally { codex.remove(); }
});

test('a version that hands the question to its model is not asked again', async () => {
  const wrong = standIn('claude', says({ type: 'result', result: 'I cannot see your usage.', num_turns: 1, usage: { output_tokens: 42 } }));
  try { assert.deepEqual(await by('claude').limits!(''), []); } finally { wrong.remove(); }
  const never = standIn('claude', "require('node:fs').writeFileSync(require('node:path').join(process.env.LEARNWITHYOURAGENT_HOME, 'asked'), '');");
  try { assert.deepEqual(await by('claude').limits!(''), []); } finally { never.remove(); }
  assert.ok(!existsSync(join(home, 'asked')), 'that would cost tokens');
});
