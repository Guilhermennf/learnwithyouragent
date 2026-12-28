// Talks to an AI service with the learner's own key, or to a model on the learner's own computer. Nearly all of them
// understand the request that OpenAI made common. What they understand of "answer in exactly this shape" differs, so
// the app tries the strictest way first and remembers what each one accepts.
import type { AgentRequest, Answer } from '../../core/agents.ts';
import { HintError } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';

export type Send = typeof fetch;
export type Reach = { id: string; label: string; url: string; key?: string; local?: boolean };
export type Model = { id: string; created?: number };

/** `about` says what kind of problem it is, for the places that can do something about it. */
export class ServiceProblem extends HintError {
  about: 'key' | 'credit' | 'limit' | 'model' | 'down' | 'other';
  constructor(about: ServiceProblem['about'], message: string, hint: string) { super(message, hint); this.about = about; }
}

export const noKey = (service: string) => new ServiceProblem('key', t('{service} did not accept the key.', { service }), t('In Settings, disconnect it and connect it again with a new key.'));
export const noCredit = (service: string) => new ServiceProblem('credit', t('Your account at {service} has no credit left.', { service }), t('Add credit there, or choose another AI in Settings.'));
export const tooMuch = (service: string, free = false) => new ServiceProblem('limit', t('{service} is busy, or you reached its limit.', { service }), free ? t('Free models answer about 50 times a day. Wait a minute and try again, or choose another AI in Settings.') : t('Wait a minute and try again, or choose another AI in Settings.'));
export const planLimit = (service: string) => new HintError(t('You reached the limit of your {service} plan.', { service }), t('Wait until it starts again, or choose another AI in Settings.'));
export const noModel = (service: string, model: string) => new ServiceProblem('model', t('{service} does not offer the model "{model}".', { service, model }), t('Choose another model in Settings.'));
export const down = (service: string) => new ServiceProblem('down', t('{service} has a problem right now.', { service }), t('Try again in a moment, or choose another AI in Settings.'));
export const silent = (service: string, local = false) => (local
  ? new ServiceProblem('down', t('{service} is not running on this computer.', { service }), t('Start it, then try again.'))
  : new ServiceProblem('down', t('{service} did not answer.', { service }), t('Check your internet connection, then try again.')));
export const slow = () => new HintError(t('Your AI took too long to answer.'), t('Try again, or choose a faster model in Settings.'));
export const cutOff = (service: string) => new HintError(t('The answer of {service} was cut off.', { service }), t('Try again, or choose another model in Settings.'));
export const odd = (service: string, said: string) => new ServiceProblem('other', t('{service} could not answer: {problem}', { service, problem: said.slice(0, 240) }), t('Try again, or choose another model in Settings.'));

/** The services word their errors differently. The status and a few words are enough to say what to do. */
function refused(to: Reach, status: number, reply: unknown, model: string): ServiceProblem {
  const body = (Array.isArray(reply) ? reply[0] : reply) as { error?: { message?: string; code?: unknown } | string; message?: string; detail?: unknown } | null;
  const error = typeof body?.error === 'object' ? body.error : null, code = String(error?.code ?? ''), said = String(error?.message ?? (typeof body?.error === 'string' ? body.error : body?.message ?? body?.detail ?? `HTTP ${status}`));
  if (status === 401 || ((status === 400 || status === 403) && /api[ _-]?key/i.test(said))) return noKey(to.label);
  if (status === 402 || code === 'insufficient_quota' || /insufficient (balance|credit|funds)|no credits|credit balance/i.test(said)) return noCredit(to.label);
  if (status === 429) return tooMuch(to.label, to.id === 'openrouter');
  if (status === 404 || code === 'model_not_found') return noModel(to.label, model);
  if (status >= 500) return down(to.label);
  return odd(to.label, said);
}

async function call(to: Reach, path: string, body: object | null, signal: AbortSignal, send: Send, model = ''): Promise<any> {
  const res = await send(`${to.url}${path}`, {
    method: body ? 'POST' : 'GET', signal, body: body ? JSON.stringify(body) : undefined,
    headers: { ...(to.key ? { authorization: `Bearer ${to.key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(to.id === 'openrouter' ? { 'x-title': 'Learn With Your Agent' } : {}) },
  }).catch((e: Error) => { if (signal.aborted) throw e; throw silent(to.label, to.local); });
  const text = await res.text();
  let reply: any = null;
  try { reply = JSON.parse(text); } catch { /* an error page of a proxy, for example */ }
  // OpenRouter can also report a problem after it has started to answer.
  if (!res.ok || reply?.error) throw refused(to, res.ok ? Number(reply.error.code) || 500 : res.status, reply, model);
  return reply;
}

/** The models of a service. It also shows whether the key works, and costs nothing. */
export async function modelsOf(to: Reach, send: Send = fetch, ms = 15_000): Promise<Model[]> {
  const reply = await call(to, '/models', null, AbortSignal.timeout(ms), send).catch(e => { if (e instanceof HintError) throw e; throw silent(to.label, to.local); });
  const list: unknown[] = Array.isArray(reply) ? reply : reply?.data ?? reply?.models ?? [];
  return list.flatMap(m => { const { id, name, created } = m as { id?: string; name?: string; created?: number }; const known = id ?? name; return known ? [{ id: known.replace(/^models\//, ''), created }] : []; });
}

/** OpenRouter shows its models to everybody, so there the key needs a question of its own. https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key */
export const proveKey = (to: Reach, send: Send = fetch): Promise<unknown> => call(to, '/key', null, AbortSignal.timeout(15_000), send).catch(e => { if (e instanceof HintError) throw e; throw silent(to.label); });

const inWords = (schema: object) => `\n\nAnswer with one JSON object that matches this JSON Schema, and nothing else:\n${JSON.stringify(schema)}`;
/** From strict to simple. The last one always works, because then the shape is part of the request itself. */
const SHAPES: ((schema: object) => { format?: object; words: string })[] = [
  schema => ({ format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } }, words: '' }),
  schema => ({ format: { type: 'json_object' }, words: inWords(schema) }),
  schema => ({ words: inWords(schema) }),
];
const accepts = new Map<string, number>();
/** Models on a computer often think aloud before they answer. */
const answerOnly = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

/** `models` is a list to try in this order. Only OpenRouter knows that. */
export async function askService(to: Reach, { system, prompt, schema, quick, signal }: AgentRequest, model: string, send: Send = fetch, models?: string[]): Promise<Answer> {
  const limit = AbortSignal.timeout(to.local ? 290_000 : 240_000), stop = AbortSignal.any([signal, limit]);
  try {
    if (to.id === 'ollama') { // its own request, because only that one can ask for enough room. The usual 4,096 tokens would cut a lesson in half. Thinking first would take a normal computer minutes.
      const r = await call({ ...to, url: new URL(to.url).origin }, '/api/chat', { model, stream: false, think: false, format: schema, options: { num_ctx: 12_288 }, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt + inWords(schema) }] }, stop, send, model);
      if (r?.done_reason === 'length') throw cutOff(to.label);
      return { answer: answerOnly(r?.message?.content ?? ''), model, tokens: { in: r?.prompt_eval_count ?? 0, out: r?.eval_count ?? 0 } };
    }
    const known = `${to.id} ${to.url} ${model}`;
    for (let i = accepts.get(known) ?? 0; ; i++) {
      const { format, words } = SHAPES[i](schema);
      try {
        const r = await call(to, '/chat/completions', {
          ...(models ? { models } : { model }), messages: [{ role: 'system', content: system }, { role: 'user', content: prompt + words }],
          ...(format ? { response_format: format } : {}), ...(quick && to.id === 'openai' ? { reasoning_effort: 'low' } : {}), ...(to.id === 'openrouter' && format ? { provider: { require_parameters: true } } : {}),
        }, stop, send, model);
        accepts.set(known, i);
        const choice = r?.choices?.[0], text = answerOnly(choice?.message?.content ?? '');
        if (choice?.finish_reason === 'length') throw cutOff(to.label);
        if (!text) throw odd(to.label, choice?.message?.refusal ?? t('The answer was empty.'));
        return { answer: text, model: r.model ?? model, tokens: r.usage && { in: r.usage.prompt_tokens ?? 0, out: r.usage.completion_tokens ?? 0 } };
      } catch (e) {
        // A service that does not know the strict shape refuses the request as a whole. Then the next way is worth a try.
        const shape = e instanceof ServiceProblem && (e.about === 'other' || (e.about === 'model' && to.id === 'openrouter'));
        if (!shape || i + 1 >= SHAPES.length || accepts.has(known)) throw e;
      }
    }
  } catch (e) { if (limit.aborted && !signal.aborted) throw slow(); throw e; }
}
