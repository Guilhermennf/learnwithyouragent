// Every AI that the learner connected inside the app: with a sign-in, with a key, or as a program on this computer.
import type { Adapter } from '../../core/agents.ts';
import { HintError } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';
import { OTHER, pickModel, SERVICES, type Service } from '../../shared/services.ts';
import { askClaude, claudeModels } from './anthropic.ts';
import { chatGpt } from './chatgpt.ts';
import { FREE_MODELS, OPENROUTER, openRouterLimits, openRouterSignIn } from './openrouter.ts';
import { askService, modelsOf, proveKey, ServiceProblem, type Model, type Reach, type Send } from './service.ts';
import { openVault, type Vault } from './vault.ts';

const LIBRARY: Record<string, string> = { ollama: 'https://ollama.com/library', lmstudio: 'https://lmstudio.ai/models' };
type Known = Pick<Service, 'id' | 'label' | 'url' | 'local'> & { prefer?: RegExp[] };
const known = (id: string): Known | undefined => (id === OPENROUTER.id ? OPENROUTER : id === OTHER ? { id, label: '', url: '' } : SERVICES.find(s => s.id === id));

/** A key only travels over a protected connection. Without one, the service has to be at home. */
function address(text: string) {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { throw new HintError(t('That is not an address.'), t('It looks like https://example.com/v1.')); }
  const home = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/i.test(url.hostname);
  if (url.protocol !== 'https:' && !home) throw new HintError(t('This address is not protected.'), t('Use one that starts with https.'));
  const path = url.pathname.replace(/\/(chat\/completions|models)?\/?$/, '');
  return { url: `${url.origin}${path || '/v1'}`, name: url.host };
}

export function connections(port: number, { vault = openVault(), send = fetch }: { vault?: Vault; /** stands in for the internet in tests */ send?: Send } = {}) {
  const gpt = chatGpt(vault, port, send), router = openRouterSignIn(port, send);
  const saved = () => vault.read().services ?? {};
  const reach = (s: Known): Reach => { const c = saved()[s.id]; return { id: s.id, label: s.label || (c?.url ? new URL(c.url).host : t('Another service')), url: c?.url ?? s.url, key: c?.key, local: s.local }; };
  const list = (to: Reach, ms?: number): Promise<Model[]> => (to.id === 'anthropic' ? claudeModels(to, send) : modelsOf(to, send, ms));

  const withKey = (id: string): Adapter => {
    const to = reach(known(id)!), model = saved()[id].model ?? '', free = id === OPENROUTER.id && !model;
    return {
      id, label: to.label,
      status: async () => ({ id, label: to.label, state: 'ready', detail: free ? t('Connected. Uses free models.') : t('Connected. Model: {model}', { model }), connected: true }),
      ask: r => (id === 'anthropic' ? askClaude(to, r, r.model || model, send) : askService(to, r, r.model || model, send, free && !r.model ? FREE_MODELS : undefined)),
      ...(id === OPENROUTER.id ? { limits: async (now: string) => openRouterLimits(await proveKey(to, send), !(now || model) || /free$/.test(now || model)) } : {}),
    };
  };
  /** Programs that run a model on this computer need no connecting: when they are open, they are in the list. */
  const onThisComputer = (s: Service): Adapter => {
    const to = reach(s), best = async (ms?: number) => pickModel(s.prefer, await list(to, ms)), is = { id: s.id, label: s.label };
    return {
      ...is,
      status: async () => {
        try { const model = await best(800); return model ? { ...is, state: 'ready', detail: t('Runs on this computer. Model: {model}', { model }) } : { ...is, state: 'missing', detail: t('It is open, but it has no model yet.'), help: LIBRARY[s.id] }; }
        catch { return { ...is, state: 'missing', detail: s.about ? t(s.about) : t('Not open on this computer.'), help: s.site }; }
      },
      ask: async r => askService(to, r, r.model || await best(), send),
    };
  };
  const adapters = (): Adapter[] => [
    ...(gpt.connected() ? [gpt.adapter] : []),
    ...Object.keys(saved()).filter(id => known(id) && !known(id)!.local).map(withKey),
    ...SERVICES.filter(s => s.local).map(onThisComputer),
  ];

  /** Tries the key first, because a wrong one should be noticed now and not in the middle of a session. */
  const connect = async (id: string, { key = '', url = '' }: { key?: string; url?: string }) => {
    const service = known(id);
    if (!service || service.local) throw new HintError(t('Not found.'), '');
    if (key && !/^[\x21-\x7e]{8,500}$/.test(key)) throw new HintError(t('That does not look like a key.'), t('Copy it again, without spaces or line breaks.'));
    if (!key && id !== OTHER) throw new HintError(t('The key is missing.'), '');
    const own = id === OTHER ? address(url) : null, to: Reach = { id, label: own?.name ?? service.label, url: own?.url ?? service.url, key: key || undefined };
    const models = await (id === OPENROUTER.id ? proveKey(to, send).then(() => []) : list(to)).catch((e): Model[] => { throw e instanceof ServiceProblem && e.about === 'key' ? new HintError(t('{service} did not accept the key.', { service: to.label }), t('Copy it again, without spaces or line breaks.')) : e instanceof ServiceProblem && e.about === 'model' ? new HintError(t('There is no AI service at this address.'), t('It looks like https://example.com/v1.')) : e; });
    const model = id === OPENROUTER.id ? '' : pickModel(service.prefer ?? [/./], models);
    if (!model && id !== OPENROUTER.id) throw new HintError(t('{service} offers no model that fits.', { service: to.label }), '');
    vault.change(s => { (s.services ??= {})[id] = { ...(key ? { key } : {}), ...(own ? { url: own.url } : {}), ...(model ? { model } : {}) }; });
  };
  const disconnect = async (id: string) => { if (id === 'chatgpt') await gpt.leave(); else vault.change(s => { delete s.services?.[id]; }); };
  const models = async (id: string): Promise<{ now: string; ids: string[] }> => {
    if (id === 'chatgpt') return { now: gpt.model(), ids: (await gpt.models()).map(m => m.id) };
    const s = known(id);
    if (!s || (!s.local && !saved()[id])) return { now: '', ids: [] };
    const all = await list(reach(s));
    return { now: saved()[id]?.model ?? (s.local ? pickModel(s.prefer ?? [], all) : ''), ids: all.map(m => m.id).sort() };
  };

  /** Two services have a sign-in page. The browser goes there and comes back to /auth on this computer. */
  const begin = (id: string) => (id === 'chatgpt' ? gpt.begin() : id === OPENROUTER.id ? router.begin() : null);
  const finish = async (id: string, query: Record<string, string | undefined>) => { if (id === 'chatgpt') await gpt.finish(query); else { const key = await router.finish(query); vault.change(s => { (s.services ??= {})[OPENROUTER.id] = { key }; }); } };
  return { adapters, connect, disconnect, models, begin, finish };
}
