// "Continue with OpenRouter": one free account for many models. The learner signs in on their page, and the app gets a
// key of its own with a limit. https://openrouter.ai/docs/guides/overview/auth/oauth
import { HintError } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';
import { challenge, secret } from './chatgpt.ts';
import { silent, type Send } from './service.ts';

const SITE = 'https://openrouter.ai';
export const OPENROUTER = { id: 'openrouter', label: 'OpenRouter', url: `${SITE}/api/v1`, keys: `${SITE}/settings/keys` };
/** Free models that keep to a shape. When the first one is busy, OpenRouter tries the next, and the last entry is any free one that can. */
export const FREE_MODELS = ['z-ai/glm-5.3:free', 'prime-intellect/intellect-4:free', 'openrouter/free'];

export function openRouterSignIn(port: number, send: Send = fetch) {
  let ticket: { verifier: string; state: string; until: number } | null = null;
  const begin = () => {
    ticket = { verifier: secret(), state: secret(), until: Date.now() + 15 * 60_000 };
    const url = new URL('/auth', SITE);
    // Free models cost nothing. The limit is for somebody who has credit and picks a paid model, and it can be changed on that page.
    for (const [k, v] of Object.entries({ callback_url: `http://localhost:${port}/auth/openrouter`, code_challenge: challenge(ticket.verifier), code_challenge_method: 'S256', key_label: 'Learn With Your Agent', limit: '5', expiration: '1-year', state: ticket.state })) url.searchParams.set(k, v);
    return url.href;
  };
  const finish = async (query: Record<string, string | undefined>): Promise<string> => {
    const mine = ticket;
    if (!query.code) throw new HintError(t('The connection was not allowed, so nothing changed.'), '');
    if (!mine || mine.until < Date.now() || query.state !== mine.state) throw new HintError(t('This sign-in is too old, or it was used already.'), t('Press the button again.'));
    ticket = null;
    const res = await send(`${SITE}/api/v1/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: query.code, code_verifier: mine.verifier, code_challenge_method: 'S256' }), signal: AbortSignal.timeout(20_000) }).catch(() => { throw silent(OPENROUTER.label); });
    const { key } = await res.json().catch(() => ({})) as { key?: string };
    if (!res.ok || !key) throw new HintError(t('{service} did not finish the sign-in.', { service: OPENROUTER.label }), t('Press the button again.'));
    return key;
  };
  return { begin, finish };
}
