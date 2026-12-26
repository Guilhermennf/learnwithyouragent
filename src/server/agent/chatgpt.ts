// "Continue with ChatGPT": the learner's own ChatGPT Plus or Pro plan answers, without a key and without Codex. OpenAI
// allows this for open source apps that run on the learner's computer and gives every copy of the app its own identity:
// https://developers.openai.com/siwc/token-sharing-open-source
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import type { Adapter, AgentRequest, Answer } from '../../core/agents.ts';
import { HintError } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';
import { pickModel, SERVICES } from '../../shared/services.ts';
import { cutOff, down, noModel, odd, silent, slow, tooMuch, type Model, type Send } from './service.ts';
import type { Vault } from './vault.ts';

const AUTH = 'https://auth.openai.com', API = 'https://api.openai.com/v1', NAME = 'ChatGPT', USE = 'chatgpt.tokens.use.direct';
const SCOPE = `openid profile email offline_access resource.invoke ${USE}`, MINUTE = 60_000;
export const USAGE = 'https://chatgpt.com/settings/usage';

export type ChatGptLogin = { /** names this copy of the app, made once */ host: string; /** what OpenAI calls this copy after the first sign-in */ client?: string; access?: string; until?: number; refresh?: string; model?: string };
type Tokens = { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; scope?: string; error?: string | { code?: string; message?: string }; error_description?: string };

export const secret = () => randomBytes(32).toString('base64url');
export const challenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

const ended = () => new HintError(t('Your sign-in to {service} has ended.', { service: NAME }), t('Open Settings and connect it again.'));
const unfinished = () => new HintError(t('{service} did not finish the sign-in.', { service: NAME }), t('Press the button again.'));

export function chatGpt(vault: Vault, port: number, send: Send = fetch) {
  const redirect = `http://127.0.0.1:${port}/auth/callback`; // OpenAI only accepts this address. Another port is fine
  let ticket: { verifier: string; state: string; nonce: string; until: number } | null = null, renewing: Promise<string> | null = null;
  const login = () => vault.read().chatgpt;
  const keep = (change: Partial<ChatGptLogin>) => vault.change(s => { s.chatgpt = { host: `urn:uuid:${randomUUID()}`, ...s.chatgpt, ...change }; });
  const forget = () => vault.change(s => { if (s.chatgpt) s.chatgpt = { host: s.chatgpt.host, client: s.chatgpt.client }; });

  const post = async (path: string, form: Record<string, string>) => {
    const res = await send(`${AUTH}/api/accounts/oauth/${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000) }).catch(() => { throw silent(NAME); });
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) as Tokens };
  };
  const store = (r: Tokens) => keep({ access: r.access_token, until: Date.now() + (r.expires_in ?? 3600) * 1000, refresh: r.refresh_token });

  /** The address of the sign-in page. What proves later that the answer belongs to it stays in the memory of this app. */
  const begin = () => {
    if (!login()?.host) keep({});
    const { client, host } = login()!, url = new URL(`${AUTH}/api/accounts/authorize`);
    ticket = { verifier: secret(), state: secret(), nonce: secret(), until: Date.now() + 15 * MINUTE };
    const query: Record<string, string> = {
      ...(client ? { client_id: client } : { client_id: 'dynamic_agent_client', agent_name_hint: 'Learn With Your Agent' }), ext_agent_host_id: host, response_type: 'code', redirect_uri: redirect, scope: SCOPE, resource: API,
      state: ticket.state, nonce: ticket.nonce, code_challenge: challenge(ticket.verifier), code_challenge_method: 'S256',
    };
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return url.href;
  };

  /** The signed note that says who signed in, for whom and for which try. */
  const check = async (token: string, client: string, nonce: string) => {
    const [head, body, signature] = token.split('.'), read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>, { kid, alg } = read(head), claims = read(body);
    const { keys } = await (await send(`${AUTH}/.well-known/jwks.json`, { signal: AbortSignal.timeout(20_000) })).json() as { keys: (JsonWebKey & { kid?: string })[] }, key = keys.find(k => k.kid === kid);
    const signed = alg === 'RS256' && key && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'));
    return signed && claims.iss === AUTH && [claims.aud].flat().includes(client) && Number(claims.exp) * 1000 > Date.now() - MINUTE && claims.nonce === nonce;
  };

  const finish = async (query: Record<string, string | undefined>) => {
    const mine = ticket;
    if (!mine || mine.until < Date.now() || query.state !== mine.state) throw new HintError(t('This sign-in is too old, or it was used already.'), t('Press the button again.'));
    ticket = null;
    if (query.error === 'access_denied') throw new HintError(t('The connection was not allowed, so nothing changed.'), '');
    const client = query.client_id || login()?.client;
    if (!query.code || !client) throw unfinished();
    keep({ client });
    const { ok, body } = await post('token', { grant_type: 'authorization_code', client_id: client, code: query.code, code_verifier: mine.verifier, redirect_uri: redirect, resource: API });
    if (!ok || !body.access_token || !body.refresh_token || !body.id_token || !await check(body.id_token, client, mine.nonce).catch(() => false)) throw unfinished();
    if (!body.scope?.split(' ').includes(USE)) throw new HintError(t('ChatGPT does not let this app use your plan.'), t('This needs ChatGPT Plus or Pro. With another plan, use a key instead.'));
    store(body);
    const list = await models().catch(() => []);
    if (list.length) keep({ model: choose(list) });
  };
  const choose = (list: Model[]) => pickModel(SERVICES.find(s => s.id === 'openai')!.prefer, list);

  const renew = async () => {
    const { client, refresh } = login() ?? {};
    if (!client || !refresh) throw ended();
    const { ok, status, body } = await post('token', { grant_type: 'refresh_token', client_id: client, refresh_token: refresh, resource: API });
    if (ok && body.access_token) { store({ ...body, refresh_token: body.refresh_token ?? refresh }); return body.access_token; }
    if (status >= 500 || status === 429) throw down(NAME); // the sign-in is fine, only this moment is bad
    forget();
    throw ended();
  };
  /** A pass is good for an hour. Two requests at the same time must not renew it twice, because the old one stops working. */
  const pass = async () => { const l = login(); return l?.access && (l.until ?? 0) - 2 * MINUTE > Date.now() ? l.access : renewing ??= renew().finally(() => { renewing = null; }); };

  const problem = (status: number, error: { code?: string; message?: string } | undefined, model: string) => {
    const code = String(error?.code ?? ''), said = error?.message ?? `HTTP ${status}`;
    if (/usage_limit_exceeded/.test(code)) return new HintError(t('You reached the limit of your ChatGPT plan.'), t('Wait until it starts again, or choose another AI in Settings.'));
    if (/not_eligible/.test(code) || status === 403) return new HintError(t('ChatGPT does not let this app use your plan.'), t('This needs ChatGPT Plus or Pro. With another plan, use a key instead.'));
    if (status === 401) return ended();
    if (status === 404 || code === 'model_not_found') return noModel(NAME, model);
    if (status === 429) return tooMuch(NAME);
    return status >= 500 ? down(NAME) : odd(NAME, said);
  };
  const failure = async (res: Response, model: string) => problem(res.status, (await res.json().catch(() => null) as { error?: { code?: string; message?: string } } | null)?.error, model);

  const models = async (): Promise<Model[]> => {
    const res = await send(`${API}/models`, { headers: { authorization: `Bearer ${await pass()}` }, signal: AbortSignal.timeout(20_000) }).catch(e => { if (e instanceof HintError) throw e; throw silent(NAME); });
    if (!res.ok) throw await failure(res, '');
    const { models: list = [] } = await res.json() as { models?: { slug: string; visibility?: string }[] };
    return list.filter(m => m.visibility === 'list').map(m => ({ id: m.slug }));
  };

  let strict = true; // whether the service takes our exact shape. When it refuses once, the shape becomes part of the request
  const ask = async ({ system, prompt, schema, quick, model: wanted, signal }: AgentRequest): Promise<Answer> => {
    let model = wanted || login()?.model || '';
    if (!model) { model = choose(await models()); keep({ model }); }
    const limit = AbortSignal.timeout(240_000), stop = AbortSignal.any([signal, limit]);
    const once = async () => send(`${API}/responses`, {
      method: 'POST', signal: stop, headers: { authorization: `Bearer ${await pass()}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({
        model, instructions: system, store: false, stream: true,
        input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: strict ? prompt : `${prompt}\n\nAnswer with one JSON object that matches this JSON Schema, and nothing else:\n${JSON.stringify(schema)}` }] }],
        ...(strict ? { text: { format: { type: 'json_schema', name: 'answer', strict: true, schema } }, ...(quick ? { reasoning: { effort: 'low' } } : {}) } : {}),
      }),
    }).catch((e: Error) => { if (e instanceof HintError || signal.aborted) throw e; throw limit.aborted ? slow() : silent(NAME); });
    let res = await once();
    if (res.status === 401) { keep({ until: 0 }); res = await once(); } // the pass was taken back early
    if (res.status === 400 && strict) { strict = false; res = await once(); }
    if (!res.ok) throw await failure(res, model);
    let text = '', done: { model?: string; usage?: { input_tokens: number; output_tokens: number } } | null = null;
    for (const line of (await res.text().catch(e => { if (signal.aborted) throw e; throw limit.aborted ? slow() : silent(NAME); })).split('\n')) {
      if (!line.startsWith('data:')) continue;
      let event: any;
      try { event = JSON.parse(line.slice(5)); } catch { continue; } // the last line says [DONE]
      if (event.type === 'response.output_text.delta') text += event.delta;
      else if (event.type === 'response.completed') done = event.response;
      else if (event.type === 'response.incomplete') throw cutOff(NAME);
      else if (event.type === 'response.failed' || event.type === 'error') throw problem(400, event.response?.error ?? event.error ?? event, model);
    }
    if (!done) throw silent(NAME);
    return { answer: text, model: done.model ?? model, tokens: done.usage && { in: done.usage.input_tokens, out: done.usage.output_tokens } };
  };

  const adapter: Adapter = {
    id: 'chatgpt', label: NAME, ask,
    status: async () => ({ id: 'chatgpt', label: NAME, state: 'ready', detail: t('Using your ChatGPT plan.'), connected: true, usage: USAGE }),
  };
  /** Says goodbye to OpenAI too, so the old sign-in is worth nothing any more. */
  const leave = async () => {
    const { client, refresh } = login() ?? {};
    forget();
    if (client && refresh) await post('revoke', { token: refresh, token_type_hint: 'refresh_token', client_id: client }).catch(() => {});
  };
  return { adapter, begin, finish, leave, models, connected: () => !!login()?.refresh, model: () => login()?.model ?? '' };
}
