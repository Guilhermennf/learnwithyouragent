// Every AI that a learner can connect inside the app. A stand-in answers instead of the internet, and every key here is invented.
import { home } from './home.ts';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import type { AgentRequest } from '../src/core/agents.ts';
import { exportAll } from '../src/core/backup.ts';
import { HintError } from '../src/core/jobs.ts';
import { connections } from '../src/server/agent/connections.ts';
import { openVault } from '../src/server/agent/vault.ts';
import { createApp } from '../src/server/http.ts';
import { loadPacks } from '../src/server/packs.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile } from '../src/server/sqlite.ts';
import type { Send } from '../src/server/agent/service.ts';

ensureFolders();
const KEY = 'invented-key-0123456789', FILE = join(home, 'connections.json');
type Seen = { url: string; method: string; headers: Headers; body: any };
/** The internet of these tests: it writes down what the app sends and gives the answers of the test. */
function internet(answer: (r: Seen) => Response | undefined | Promise<Response | undefined>) {
  const seen: Seen[] = [];
  const send: Send = async (input, init = {}) => {
    const text = init.body === undefined || init.body === null ? '' : String(init.body), r: Seen = { url: String(input instanceof Request ? input.url : input), method: init.method ?? 'GET', headers: new Headers(init.headers), body: text.startsWith('{') ? JSON.parse(text) : text };
    seen.push(r);
    const res = await answer(r);
    if (!res) throw new TypeError('fetch failed');
    return res;
  };
  return { send, seen };
}
const says = (value: unknown, model = 'some-model') => Response.json({ model, usage: { prompt_tokens: 12, completion_tokens: 3 }, choices: [{ finish_reason: 'stop', message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] });
const no = (status: number, message: string, code?: string) => Response.json({ error: { message, code } }, { status });
const request = (more: Partial<AgentRequest> = {}): AgentRequest => ({ system: 'You are a coach.', prompt: 'Correct this.', schema: { type: 'object', properties: { ok: { type: 'boolean' } } }, model: '', quick: true, signal: new AbortController().signal, ...more });
const hint = (words: RegExp, tip?: RegExp) => (e: unknown) => { assert.ok(e instanceof HintError, String(e)); assert.match(e.message, words); if (tip) assert.match(e.hint, tip); return true; };
let files = 0;
const fresh = (answer: Parameters<typeof internet>[0]) => { const net = internet(answer), vault = openVault(join(home, `vault-${files++}.json`)); return { ...net, vault, all: connections(4747, { vault, send: net.send }) }; };
const adapter = (all: ReturnType<typeof connections>, id: string) => all.adapters().find(a => a.id === id)!;

test('a key is tried before it is kept, and the app picks a fitting model by itself', async () => {
  const { all, seen, vault } = fresh(r => (r.url.endsWith('/models') ? Response.json({ data: [{ id: 'models/gemini-3.5-flash' }, { id: 'models/gemini-3.5-pro' }, { id: 'models/gemini-embedding-2' }] }) : says({ ok: true })));
  await all.connect('gemini', { key: KEY });
  assert.deepEqual(vault.read().services, { gemini: { key: KEY, model: 'gemini-3.5-flash' } });
  assert.equal(seen[0].headers.get('authorization'), `Bearer ${KEY}`);
  const gemini = adapter(all, 'gemini'), status = await gemini.status();
  assert.deepEqual([status.state, status.connected, status.detail], ['ready', true, 'Connected. Model: gemini-3.5-flash']);
  assert.ok(!JSON.stringify(status).includes(KEY));
  assert.deepEqual(await gemini.ask(request()), { answer: '{"ok":true}', model: 'some-model', tokens: { in: 12, out: 3 } });
  assert.deepEqual([seen.at(-1)!.url, seen.at(-1)!.body.model], ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'gemini-3.5-flash']);
  await all.disconnect('gemini');
  assert.deepEqual([vault.read().services, adapter(all, 'gemini')], [{}, undefined]);
});

test('a wrong key is never kept, whatever the service calls it', async () => {
  for (const [id, wrong] of [['openai', no(401, 'Incorrect API key provided')], ['gemini', no(400, 'API key not valid. Please pass a valid API key.')], ['xai', no(400, 'Incorrect API key provided')], ['openrouter', no(401, 'User not found.')]] as const) {
    const { all, vault } = fresh(r => (id === 'openrouter' && r.url.endsWith('/models') ? Response.json({ data: [{ id: 'free/one' }] }) : wrong.clone()));
    await assert.rejects(all.connect(id, { key: KEY }), hint(/did not accept the key/, /Copy it again/), id);
    assert.deepEqual(vault.read(), {}, id);
  }
  const { all, seen } = fresh(() => undefined);
  await assert.rejects(all.connect('openai', { key: 'two words' }), hint(/does not look like a key/));
  await assert.rejects(all.connect('openai', {}), hint(/key is missing/));
  await assert.rejects(all.connect('nobody', { key: KEY }), hint(/Not found/));
  assert.equal(seen.length, 0, 'none of these left the computer');
  await assert.rejects(all.connect('openai', { key: KEY }), hint(/did not answer/, /internet/));
});

test('another service only gets a key over a protected connection, or at home', async () => {
  const { all, seen, vault } = fresh(() => Response.json({ data: [{ id: 'my-model' }] }));
  await assert.rejects(all.connect('other', { url: 'http://example.com/v1', key: KEY }), hint(/not protected/, /https/));
  await assert.rejects(all.connect('other', { url: 'not an address', key: KEY }), hint(/not an address/));
  assert.equal(seen.length, 0);
  await all.connect('other', { url: 'llm.example.com/v1/chat/completions', key: KEY });
  assert.deepEqual([seen[0].url, vault.read().services!.other], ['https://llm.example.com/v1/models', { key: KEY, url: 'https://llm.example.com/v1', model: 'my-model' }]);
  assert.equal(adapter(all, 'other').label, 'llm.example.com');
  await all.connect('other', { url: 'http://192.168.0.7:8000' });
  assert.deepEqual([seen[1].url, seen[1].headers.get('authorization')], ['http://192.168.0.7:8000/v1/models', null]);
});

test('a service that does not know our exact shape is asked in a simpler way, and the app remembers it', async () => {
  const { all, seen } = fresh(r => (r.url.endsWith('/models') ? Response.json({ data: [{ id: 'deepseek-flash' }] }) : r.body.response_format?.type === 'json_schema' ? no(400, 'This response_format type is unavailable now') : says({ ok: true })));
  await all.connect('deepseek', { key: KEY });
  const ways = () => seen.filter(r => r.body).map(r => r.body.response_format?.type);
  await adapter(all, 'deepseek').ask(request());
  assert.deepEqual(ways(), ['json_schema', 'json_object']);
  assert.match(seen.at(-1)!.body.messages[1].content, /JSON Schema/, 'then the shape is part of the request');
  await adapter(all, 'deepseek').ask(request());
  assert.deepEqual(ways(), ['json_schema', 'json_object', 'json_object']);
});

test('what goes wrong is said in words that help', async () => {
  let answer: Response | undefined;
  const { all } = fresh(r => (r.url.endsWith('/models') ? Response.json({ data: [{ id: 'gpt-6-sol' }] }) : answer?.clone()));
  await all.connect('openai', { key: KEY });
  const fails = (res: Response | undefined, words: RegExp, tip?: RegExp) => { answer = res; return assert.rejects(adapter(all, 'openai').ask(request()), hint(words, tip)); };
  await fails(no(402, 'Payment required'), /no credit left/, /Add credit/);
  await fails(no(429, 'You exceeded your current quota', 'insufficient_quota'), /no credit left/);
  await fails(no(429, 'Slow down'), /busy, or you reached its limit/);
  await fails(no(404, 'The model does not exist', 'model_not_found'), /does not offer the model "gpt-6-sol"/, /another model/);
  await fails(no(503, 'Overloaded'), /has a problem right now/);
  await fails(new Response('<html>proxy</html>', { status: 502 }), /has a problem right now/);
  await fails(undefined, /did not answer/);
  await fails(Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"ok":' } }] }), /was cut off/);
  const stop = new AbortController(); stop.abort();
  answer = undefined;
  await assert.rejects(adapter(all, 'openai').ask(request({ signal: stop.signal })), e => !(e instanceof HintError), 'what the learner cancels needs no words');
});

test('a model on this computer appears by itself and needs no key', async () => {
  const { all, seen } = fresh(r => (!r.url.startsWith('http://127.0.0.1:11434') ? undefined : r.url.endsWith('/v1/models') ? Response.json({ data: [{ id: 'nomic-embed-text', created: 9 }, { id: 'qwen4:14b', created: 5 }, { id: 'llama4:8b', created: 3 }] })
    : Response.json({ message: { content: '<think>Hm, {"ok": false}?</think>{"ok":true}' }, done_reason: 'stop', prompt_eval_count: 20, eval_count: 4 })));
  const ollama = adapter(all, 'ollama'), studio = adapter(all, 'lmstudio');
  assert.deepEqual([(await ollama.status()).state, (await ollama.status()).detail, (await studio.status()).state], ['ready', 'Runs on this computer. Model: qwen4:14b', 'missing']);
  assert.deepEqual(await ollama.ask(request()), { answer: '{"ok":true}', model: 'qwen4:14b', tokens: { in: 20, out: 4 } });
  const { url, body, headers } = seen.at(-1)!;
  assert.equal(url, 'http://127.0.0.1:11434/api/chat');
  assert.ok(body.options.num_ctx > 8000, 'its usual room would cut a lesson in half');
  assert.deepEqual([body.format, headers.get('authorization')], [request().schema, null]);
  await assert.rejects(studio.ask(request()), hint(/LM Studio is not running/));
});

test('Claude with a key goes through its own package', async () => {
  const { all, seen } = fresh(r => (r.url.includes('/v1/models') ? Response.json({ data: [{ id: 'claude-opus-5-6', type: 'model', display_name: 'Claude Opus 5.6', created_at: '2026-11-01T00:00:00Z' }], has_more: false })
    : Response.json({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }], usage: { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 3 } })));
  await all.connect('anthropic', { key: KEY });
  assert.deepEqual(await adapter(all, 'anthropic').ask(request()), { answer: '{"ok":true}', model: 'claude-opus-5-6', tokens: { in: 7, out: 3 } });
  const { url, headers, body } = seen.at(-1)!;
  assert.ok(url.startsWith('https://api.anthropic.com/v1/messages'));
  assert.ok(`${headers.get('x-api-key')} ${headers.get('authorization')}`.includes(KEY), 'the package chooses the header');
  assert.deepEqual([body.output_config.format.type, body.output_config.effort], ['json_schema', 'low']);
  const wrong = fresh(() => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }));
  await assert.rejects(wrong.all.connect('anthropic', { key: KEY }), hint(/did not accept the key/));
});

/* ---------- the two sign-in pages ---------- */

test('OpenRouter: the code in the address is worth nothing without the secret of this app', async () => {
  const { all, seen, vault } = fresh(r => (r.url.endsWith('/auth/keys') ? Response.json({ key: KEY }) : says({ ok: true }, 'z-ai/some:free')));
  const q = new URL(all.begin('openrouter')!), state = q.searchParams.get('state')!;
  assert.deepEqual([q.origin + q.pathname, q.searchParams.get('callback_url'), q.searchParams.get('code_challenge_method')], ['https://openrouter.ai/auth', 'http://localhost:4747/auth/openrouter', 'S256']);
  await assert.rejects(all.finish('openrouter', { code: 'abc', state: 'somebody else' }), hint(/too old, or it was used already/));
  assert.equal(seen.length, 0);
  await all.finish('openrouter', { code: 'abc', state });
  const { code, code_verifier } = seen[0].body;
  assert.deepEqual([code, createHash('sha256').update(code_verifier).digest('base64url')], ['abc', q.searchParams.get('code_challenge')]);
  assert.ok(!q.href.includes(code_verifier), 'the secret only leaves the app for the exchange');
  assert.deepEqual(vault.read().services, { openrouter: { key: KEY } });
  await assert.rejects(all.finish('openrouter', { code: 'abc', state }), hint(/used already/));
  await adapter(all, 'openrouter').ask(request());
  assert.deepEqual([seen.at(-1)!.body.models.length > 1, seen.at(-1)!.body.model, seen.at(-1)!.body.provider], [true, undefined, { require_parameters: true }], 'free models, one after the other');
  await adapter(all, 'openrouter').ask(request({ model: 'some/model' }));
  assert.deepEqual([seen.at(-1)!.body.model, seen.at(-1)!.body.models], ['some/model', undefined]);
});

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), SCOPES = 'openid resource.invoke chatgpt.tokens.use.direct';
const note = (claims: object) => { const part = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url'), text = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`; return `${text}.${sign('RSA-SHA256', Buffer.from(text), privateKey).toString('base64url')}`; };
/** OpenAI as the app sees it: a sign-in, passes that end, and answers in small pieces. */
function openai(more: { claims?: object; scope?: string } = {}) {
  let nonce = '', pass = 0;
  const state = { valid: '', renewals: 0, revoked: '', refuse: 0 };
  const net = fresh(async r => {
    if (r.url.endsWith('jwks.json')) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    if (r.url.endsWith('/oauth/revoke')) { state.revoked = new URLSearchParams(r.body).get('token')!; return Response.json({}); }
    if (r.url.endsWith('/oauth/token')) {
      const form = new URLSearchParams(r.body), renew = form.get('grant_type') === 'refresh_token';
      if (renew) { state.renewals++; await new Promise(done => setTimeout(done, 10)); if (form.get('refresh_token') !== `refresh-${pass}`) return Response.json({ error: 'invalid_grant' }, { status: 400 }); }
      state.valid = `pass-${++pass}`;
      return Response.json({ access_token: state.valid, refresh_token: `refresh-${pass}`, expires_in: 3600, scope: more.scope ?? SCOPES, ...(renew ? {} : { id_token: note({ iss: 'https://auth.openai.com', aud: 'agent-1', exp: Date.now() / 1000 + 600, nonce, ...more.claims }) }) });
    }
    if (r.headers.get('authorization') !== `Bearer ${state.valid}`) return no(401, 'Expired');
    if (r.url.endsWith('/models')) return Response.json({ models: [{ slug: 'gpt-6-sol', visibility: 'list' }, { slug: 'gpt-7-secret', visibility: 'hide' }] });
    if (state.refuse) return no(state.refuse, 'No', state.refuse === 429 ? 'usage_limit_exceeded' : undefined);
    const events = [{ type: 'response.output_text.delta', delta: '{"ok"' }, { type: 'response.output_text.delta', delta: ':true}' }, { type: 'response.completed', response: { model: 'gpt-6-sol', usage: { input_tokens: 9, output_tokens: 2 } } }];
    return new Response(`${events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n`).join('\n')}\ndata: [DONE]\n`);
  });
  const begin = () => { const q = new URL(net.all.begin('chatgpt')!).searchParams; nonce = q.get('nonce')!; return q; };
  const signIn = () => net.all.finish('chatgpt', { code: 'abc', state: begin().get('state')!, client_id: 'agent-1' });
  return { ...net, state, begin, signIn };
}

test('ChatGPT: signing in connects the plan of the learner', async () => {
  const { all, seen, vault, begin, signIn } = openai(), first = begin();
  assert.deepEqual([first.get('client_id'), first.get('redirect_uri'), first.get('code_challenge_method')], ['dynamic_agent_client', 'http://127.0.0.1:4747/auth/callback', 'S256']);
  assert.match(first.get('ext_agent_host_id')!, /^urn:uuid:/);
  assert.equal(adapter(all, 'chatgpt'), undefined, 'not in the list before somebody signed in');
  await signIn();
  const saved = vault.read().chatgpt!;
  assert.deepEqual([saved.client, saved.access, saved.refresh, saved.model, saved.host], ['agent-1', 'pass-1', 'refresh-1', 'gpt-6-sol', first.get('ext_agent_host_id')]);
  assert.deepEqual(await adapter(all, 'chatgpt').ask(request()), { answer: '{"ok":true}', model: 'gpt-6-sol', tokens: { in: 9, out: 2 } });
  assert.deepEqual([seen.at(-1)!.body.store, seen.at(-1)!.body.stream, seen.at(-1)!.body.text.format.strict], [false, true, true]);
  assert.equal(begin().get('client_id'), 'agent-1', 'the next time it is the same app');
});

test('ChatGPT: a sign-in that does not belong to this try is refused', async () => {
  for (const claims of [{ nonce: 'another try' }, { aud: 'another app' }, { iss: 'https://evil.example' }, { exp: 1 }]) {
    const { signIn, vault } = openai({ claims });
    await assert.rejects(signIn(), hint(/did not finish the sign-in/));
    assert.equal(vault.read().chatgpt!.refresh, undefined, JSON.stringify(claims));
  }
  await assert.rejects(openai({ scope: 'openid' }).signIn(), hint(/does not let this app use your plan/, /Plus or Pro/));
  const { all, begin } = openai();
  await assert.rejects(all.finish('chatgpt', { code: 'abc', state: 'guess', client_id: 'agent-1' }), hint(/used already/));
  await assert.rejects(all.finish('chatgpt', { error: 'access_denied', state: begin().get('state')! }), hint(/not allowed, so nothing changed/));
});

test('ChatGPT: a pass that ended is renewed once, and a sign-in that ended is said', async () => {
  const { all, vault, state, signIn } = openai();
  await signIn();
  vault.change(s => { s.chatgpt!.until = Date.now(); });
  const chatgpt = adapter(all, 'chatgpt');
  await Promise.all([chatgpt.ask(request()), chatgpt.ask(request()), chatgpt.ask(request())]);
  assert.equal(state.renewals, 1, 'three requests at the same time');
  state.valid = 'taken back';
  await chatgpt.ask(request());
  assert.equal(state.renewals, 2, 'also when it was taken back early');
  state.refuse = 429;
  await assert.rejects(chatgpt.ask(request()), hint(/reached the limit of your ChatGPT plan/));
  state.refuse = 0;
  vault.change(s => { s.chatgpt!.until = 0; s.chatgpt!.refresh = 'too old'; });
  await assert.rejects(chatgpt.ask(request()), hint(/sign-in to ChatGPT has ended/, /connect it again/));
  assert.equal(adapter(all, 'chatgpt'), undefined);
});

test('ChatGPT: disconnecting also ends the sign-in at OpenAI', async () => {
  const { all, vault, state, signIn } = openai();
  await signIn();
  await all.disconnect('chatgpt');
  assert.deepEqual([state.revoked, vault.read().chatgpt!.access, vault.read().chatgpt!.refresh, all.adapters().some(a => a.id === 'chatgpt')], ['refresh-1', undefined, undefined, false]);
});

/* ---------- inside the app ---------- */

type Call = { method?: string; json?: unknown; ip?: string; host?: string; headers?: Record<string, string> };
function client(answer: Parameters<typeof internet>[0], options: Partial<Parameters<typeof createApp>[0]> = {}) {
  const net = internet(answer), db = openFile(':memory:'), made = createApp({ db, packs: loadPacks(), send: net.send, ...options });
  const call = (path: string, o: Call = {}) => made.app.request(`http://localhost${path}`, { method: o.method ?? (o.json ? 'POST' : 'GET'), body: o.json ? JSON.stringify(o.json) : undefined, headers: { host: o.host ?? 'localhost:4747', 'x-app': '1', ...o.headers } }, { incoming: { socket: { remoteAddress: o.ip ?? '127.0.0.1' } } });
  return { ...net, ...made, db, call };
}
beforeEach(() => openVault(FILE).change(s => { delete s.services; delete s.chatgpt; }));

test('a connected AI is used at once, and its key stays in one file', async () => {
  const { call, db } = client(r => (r.url.endsWith('/models') ? Response.json({ data: [{ id: 'gemini-3.5-flash' }] }) : says({ ok: true })));
  db.settings.set({ agent: 'claude', model: 'a model of another AI' });
  assert.equal((await call('/api/connect/gemini', { json: { key: KEY } })).status, 200);
  assert.ok(readFileSync(FILE, 'utf8').includes(KEY));
  if (process.platform !== 'win32') assert.equal(statSync(FILE).mode & 0o777, 0o600, 'only the learner can read it');
  const { agent, model } = db.settings.get();
  assert.deepEqual([agent, model], ['gemini', '']);
  for (const path of ['/api/state', '/api/setup', '/api/connect', '/api/connect/gemini/models', '/api/export/backup']) assert.ok(!(await (await call(path)).text()).includes(KEY), path);
  assert.ok(!JSON.stringify([exportAll(db), db.all('SELECT * FROM kv')]).includes(KEY));
  assert.equal((await call('/api/connect/gemini', { method: 'DELETE' })).status, 200);
  assert.deepEqual([db.settings.get().agent, readFileSync(FILE, 'utf8').includes(KEY)], ['auto', false]);
});

test('only the person at the computer can connect something', async () => {
  const phone = { ip: '192.168.0.20', host: '192.168.0.5:4747' }, { call, phoneCode, seen } = client(() => undefined, { lan: true, hosts: ['192.168.0.5'] });
  const cookie = (await call('/api/pair', { ...phone, json: { code: phoneCode() } })).headers.get('set-cookie')!.split(';')[0], joined = { ...phone, headers: { cookie } };
  for (const [path, more] of [['/api/connect', {}], ['/api/connect/gemini', { json: { key: KEY } }], ['/api/connect/gemini', { method: 'DELETE' }], ['/api/connect/gemini/models', {}], ['/auth/callback?code=a&state=b', {}], ['/auth/openrouter?code=a&state=b', {}]] as const) assert.equal((await call(path, { ...joined, ...more })).status, 403, path);
  assert.equal((await call('/api/connect/gemini', { json: { key: KEY }, headers: { 'x-app': '' } })).status, 403, 'another website');
  assert.deepEqual([seen.filter(r => !r.url.startsWith('http://127.0.0.1')).length, existsSync(FILE) && readFileSync(FILE, 'utf8').includes(KEY)], [0, false]);
});

test('the browser comes back from a sign-in page to the screen where it started, and hears the result once', async () => {
  const { call, db } = client(r => (r.url.endsWith('/auth/keys') ? Response.json({ key: KEY }) : undefined));
  const start = async () => new URL((await (await call('/api/connect/openrouter', { json: { back: 'settings' } })).json() as { page: string }).page).searchParams.get('state');
  const wrong = (await start(), await call('/auth/openrouter?code=abc&state=guess'));
  assert.deepEqual([wrong.status, wrong.headers.get('location')], [302, 'http://localhost:4747/#/settings']);
  assert.match((await (await call('/api/connect')).json() as { error: string }).error, /too old/);
  assert.notEqual(db.settings.get().agent, 'openrouter');
  const right = await call(`/auth/openrouter?code=abc&state=${await start()}`);
  assert.equal(right.headers.get('location'), 'http://localhost:4747/#/settings', 'without the code in the address');
  assert.deepEqual([await (await call('/api/connect')).json(), await (await call('/api/connect')).json()], [{ id: 'openrouter' }, null]);
  assert.equal(db.settings.get().agent, 'openrouter');
  assert.equal((await call('/api/connect/openrouter', { json: { back: '//evil.example' } })).status, 400);
});
