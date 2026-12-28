import { useCallback, useEffect, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import type { AgentStatus } from '../../shared/schema.ts';
import { OTHER, SERVICES } from '../../shared/services.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useSignIn } from '../lib/app.tsx';
import { JobPanel } from './JobPanel.tsx';
import { Button, Choice, Field, Icon, Notice, Problem, Sheet } from './ui.tsx';

export type SetupInfo = { agents: AgentStatus[]; /** this page runs on the same computer as the app */ here: boolean; voices: { id: string; label: string }[]; video?: { ready: boolean; missing: string[] }; lastSync?: number | null; home?: string; /** whether there is one on the desktop, and null where there cannot be one */ icon?: boolean | null; mcp?: string };
const NAMES: Record<string, string> = { chatgpt: 'ChatGPT', openrouter: 'OpenRouter' };

/** Every AI the learner can use, and the ways to connect another one. `back` is the screen to return to from a sign-in page. */
export function AgentPicker({ back = '', onConnected }: { back?: string; onConnected?: () => void }) {
  const { state, refresh, toast } = useApp(), [info, setInfo] = useState<SetupInfo | null>(null), [error, setError] = useState<ApiError | null>(null), [checking, setChecking] = useState(false), [withKey, setWithKey] = useState(false), [first, setFirst] = useState(false);
  const { signIn, job, error: signInError, clear } = useSignIn();
  const check = useCallback(async (fresh: boolean) => {
    setChecking(true);
    try { setInfo(await api<SetupInfo>(`/setup${fresh ? '?fresh=1' : ''}`)); setError(null); await refresh(); } catch (e) { setError(e as ApiError); } finally { setChecking(false); }
  }, [refresh]);
  const connected = (id: string, name: string) => { if (id === 'chatgpt') setFirst(true); else toast(t('{service} is connected.', { service: name })); onConnected?.(); };
  useEffect(() => {
    // The browser may just have come back from a sign-in page.
    void api<{ id: string; error?: string; hint?: string } | null>('/connect').catch(() => null).then(async news => {
      await check(false);
      if (news?.error) setError({ name: '', message: news.error, hint: news.hint, status: 409 });
      else if (news) connected(news.id, NAMES[news.id]);
    });
  }, []);
  const nothing = !!info && !job && !info.agents.some(a => a.state === 'ready' && a.id !== 'manual');
  // Somebody who comes back from installing a program finds it here, without pressing anything.
  useEffect(() => { if (!nothing) return; const back = () => void check(true); addEventListener('focus', back); return () => removeEventListener('focus', back); }, [nothing, check]);
  if (!info) return error ? <Problem error={error} onRetry={() => void check(true)} /> : <p className="quiet">{t('Looking for an AI on this computer...')}</p>;

  const using = state.settings.agent === 'auto' ? state.agent?.id ?? 'manual' : state.settings.agent, now = info.agents.find(a => a.id === using);
  const act = async (work: () => Promise<unknown>) => { clear(); try { setError(null); await work(); await check(false); } catch (e) { setError(e as ApiError); } };
  const pick = (agent: string) => act(() => api('/settings', { method: 'PUT', json: { agent, model: '' } }));
  /** Whoever installs a program or signs in to it wants to use it, so it is also picked. */
  const start = async (id: string) => { if (await signIn(id)) { await pick(id); onConnected?.(); } };
  const page = (id: string) => act(async () => { location.href = (await api<{ page: string }>(`/connect/${id}`, { json: { back } })).page; });
  const action = (a: AgentStatus) => (a.state === 'signed-out' ? info.here && !job && <Button small aria-label={t('Sign in to {service}', { service: a.label })} onClick={() => void start(a.id)}>{t('Sign in')}</Button>
    : a.connected && info.here && <Button small look="line" aria-label={t('Disconnect {service}', { service: a.label })} onClick={() => void act(() => api(`/connect/${a.id}`, { method: 'DELETE' }))}>{t('Disconnect')}</Button>) || undefined;
  const rows = info.agents.filter(a => a.state !== 'missing'), some = rows.some(a => a.id !== 'manual');
  // Codex is for developers who have it already. Everybody else with a ChatGPT plan connects that directly.
  const others = info.agents.filter(a => a.state === 'missing' && a.help && a.id !== 'codex');
  return (
    <div className="agents">
      {first && <Notice action={<Button small onClick={() => setFirst(false)}>{t('Got it')}</Button>}>{t('You are using your ChatGPT plan. What the app asks counts towards its limits.')}</Notice>}
      {some && <Choice label={t('Use this one')} value={using} onChange={a => void pick(a)} options={rows.map(a => ({ value: a.id, label: a.label, action: action(a), hint: a.state === 'signed-out' && !info.here ? t('Signed out. Sign in on the computer where it is installed.') : a.detail }))} />}
      {now?.usage && <a className="hint" href={now.usage} target="_blank" rel="noreferrer">{t('Manage usage')}</a>}
      <Problem error={error} />
      <JobPanel job={job} error={signInError} />
      {info.here && !job && <>
        {some && <h3>{t('Connect another one')}</h3>}
        <ul className="group">
          {!info.agents.some(a => a.id === 'chatgpt') && <li><button type="button" className="link-row" data-oai-siwc-button onClick={() => void page('chatgpt')}><span><strong>{t('Continue with ChatGPT')}</strong><small>{t('Uses your ChatGPT Plus or Pro plan. No key needed.')}</small></span><Icon name="chevron" size={18} /></button></li>}
          {others.filter(a => a.install).map(a => <li key={a.id}><button type="button" className="link-row" onClick={() => void start(a.id)}><span><strong>{t('Install {program}', { program: a.label })}</strong><small>{t('For a paid Claude plan (Pro or Max). A window with the official installer opens, then the sign-in. You do not have to type anything.')}</small></span><Icon name="chevron" size={18} /></button></li>)}
          {!info.agents.some(a => a.id === 'openrouter') && <li><button type="button" className="link-row" onClick={() => void page('openrouter')}><span><strong>{t('Continue with OpenRouter')}</strong><small>{t('Free models with a free account, about 50 answers a day. They may learn from what you say.')}</small></span><Icon name="chevron" size={18} /></button></li>}
          {others.filter(a => !a.install).map(a => <li key={a.id}><a className="link-row" href={a.help} target="_blank" rel="noreferrer"><span><strong>{a.label}</strong><small>{a.detail}</small></span><Icon name="chevron" size={18} /></a></li>)}
          <li><button type="button" className="link-row" onClick={() => setWithKey(true)}><span><strong>{t('Use a key')}</strong><small>{t('Gemini, OpenAI, Claude, Grok, DeepSeek, Mistral and others.')}</small></span><Icon name="chevron" size={18} /></button></li>
        </ul>
        <p className="hint">{t('Ollama and LM Studio appear here by themselves while they are open and have a model.')}</p>
        <Button small look="line" disabled={checking} onClick={() => { clear(); void check(true); }}>{checking ? t('Checking...') : t('Check again')}</Button>
      </>}
      {withKey && <KeySheet onClose={() => setWithKey(false)} onDone={(id, name) => { setWithKey(false); void check(false).then(() => connected(id, name)); }} />}
    </div>
  );
}

/** A key from the page of a service. It goes to the app on this computer and is never shown again. */
function KeySheet({ onClose, onDone }: { onClose: () => void; onDone: (id: string, name: string) => void }) {
  const services = SERVICES.filter(s => !s.local), [id, setId] = useState(services[0].id), [key, setKey] = useState(''), [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null);
  const service = services.find(s => s.id === id), name = service?.label ?? t('the service');
  const connect = async () => { setBusy(true); setError(null); try { await api(`/connect/${id}`, { json: { key: key.trim(), ...(id === OTHER ? { url: url.trim() } : {}) } }); onDone(id, name); } catch (e) { setError(e as ApiError); } finally { setBusy(false); } };
  return (
    <Sheet title={t('Use a key')} onClose={onClose}>
      <form autoComplete="off" onSubmit={e => { e.preventDefault(); void connect(); }}>
        <Field label={t('Service')}>{f => <select id={f} value={id} onChange={e => { setId(e.target.value); setKey(''); setError(null); }}>{services.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}<option value={OTHER}>{t('Another service')}</option></select>}</Field>
        {id === OTHER && <Field label={t('Address')} hint={t('For every service that understands the same requests as OpenAI, also one in your own network.')}>{f => <input id={f} type="url" dir="ltr" placeholder="https://example.com/v1" value={url} onChange={e => setUrl(e.target.value)} />}</Field>}
        <Field label={id === OTHER ? t('Key (optional)') : t('Key')} hint={service?.keys && <a href={service.keys} target="_blank" rel="noreferrer">{t('Get a key from {service}', { service: name })}</a>}>{f => <input id={f} type="password" dir="ltr" autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} />}</Field>
        <p className="hint">{t('The key stays in a file on this computer, and only {service} gets it.', { service: name })} {service?.free ? t('It has a free plan with a daily limit. On that plan, the service may learn from what you say.') : t('The service may charge you for what the app asks. You can set a limit on its page.')}</p>
        <Problem error={error} />
        <Button type="submit" disabled={busy || (id === OTHER ? !url.trim() : !key.trim())}>{busy ? t('Checking...') : t('Connect')}</Button>
      </form>
    </Sheet>
  );
}
