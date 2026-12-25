// An agent for the website. A page cannot start Claude Code or Codex, so the learner can connect a free OpenRouter
// account instead. The key it gives us can spend the learner's money, so it is never written anywhere: it stays in the
// memory of this page and is gone when the page closes. https://openrouter.ai/docs/guides/overview/auth/oauth
import type { Adapter, AgentRequest, Answer } from '../../core/agents.ts';
import { HintError } from '../../core/jobs.ts';

const SITE = 'https://openrouter.ai';
/** Free models that keep to a JSON schema. When the first one is busy, OpenRouter tries the next, and the last entry is any free one that can. */
export const FREE_MODELS = ['z-ai/glm-5.3:free', 'prime-intellect/intellect-4:free', 'openrouter/free'];

const text = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => text(crypto.getRandomValues(new Uint8Array(32)));

/** OpenRouter shows the limit of one dollar and one day, and the learner can change both there. Free models cost nothing. */
export type Ticket = { verifier: string; state: string; url: string };
/** One try to sign in. OpenRouter sends a code back to our page, and the code is worth nothing without the verifier. */
export async function newTicket(back: string): Promise<Ticket> {
  const verifier = random(), state = random(), url = new URL('/auth', SITE);
  const challenge = text(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  for (const [k, v] of Object.entries({ callback_url: back, code_challenge: challenge, code_challenge_method: 'S256', key_label: 'Learn With Your Agent', limit: '1', expiration: '1-day', state })) url.searchParams.set(k, v);
  return { verifier, state, url: url.href };
}

export async function keyFor(code: string, verifier: string, send: typeof fetch = fetch): Promise<string> {
  const res = await send(`${SITE}/api/v1/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
  const { key } = await res.json().catch(() => ({})) as { key?: string };
  if (!res.ok || !key) throw new HintError('OpenRouter did not accept the sign-in.', 'A code works once and for ten minutes. Press the button again.');
  return key;
}

const PROBLEMS: Record<number, [string, string]> = {
  401: ['OpenRouter does not know this connection any more.', 'Connect it again.'],
  402: ['Your OpenRouter account has no credit for this model.', 'Clear the model in Settings to use a free one.'],
  403: ['OpenRouter refused this request.', 'Try other words, or choose another model in Settings.'],
  404: ['No free model may answer you yet.', 'Free models can use what you send for training. Allow that at openrouter.ai/settings/privacy, or choose a paid model in Settings.'],
  429: ['The free models are busy, or you used your 50 free requests of today.', 'Wait a minute and try again. You can also choose "Any chatbot".'],
};

export function openRouter(send: typeof fetch = (...a) => fetch(...a)) {
  let key = '';
  const ask = async ({ system, prompt, schema, model, signal }: AgentRequest): Promise<Answer> => {
    if (!key) throw new HintError('OpenRouter is not connected.', 'Sign in, and this continues where it stopped.', 'openrouter');
    const res = await send(`${SITE}/api/v1/chat/completions`, {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Learn With Your Agent' },
      body: JSON.stringify({
        ...(model ? { model } : { models: FREE_MODELS }), messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } }, provider: { require_parameters: true },
      }),
    }).catch((e: Error) => { if (e.name === 'AbortError') throw e; throw new HintError('OpenRouter did not answer.', 'Check your internet connection, then try again.'); });
    const data = await res.json().catch(() => null) as { model?: string; usage?: { prompt_tokens: number; completion_tokens: number }; choices?: { message?: { content?: string } }[]; error?: { code?: number; message?: string } } | null;
    const status = res.ok ? data?.error?.code : res.status; // a model can also fail after the answer has started
    if (status) {
      if (status === 401) key = '';
      const [what, hint] = PROBLEMS[status] ?? [`OpenRouter could not answer (${data?.error?.message?.slice(0, 200) ?? status}).`, 'Try again in a moment.'];
      throw new HintError(what, hint, status === 401 ? 'openrouter' : undefined);
    }
    return { answer: data?.choices?.[0]?.message?.content ?? '', model: data?.model, tokens: data?.usage && { in: data.usage.prompt_tokens, out: data.usage.completion_tokens } };
  };
  const is = { id: 'openrouter', label: 'OpenRouter' };
  const adapter: Adapter = {
    ...is, ask,
    status: async () => (key ? { ...is, state: 'ready', detail: 'Connected until you close this page.' } : { ...is, state: 'signed-out', detail: 'Free account, 50 requests a day. No card needed.' }),
  };
  return { adapter, connect: (k: string) => { key = k; }, disconnect: () => { key = ''; } };
}
