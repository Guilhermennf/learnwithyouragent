import { useCallback, useEffect, useState } from 'react';
import type { AgentStatus } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useSignIn } from '../lib/app.tsx';
import { JobPanel } from './JobPanel.tsx';
import { Button, Choice, Problem } from './ui.tsx';

export type SetupInfo = { agents: AgentStatus[]; /** this page runs on the same computer as the agents */ here: boolean; voices: { id: string; label: string }[]; video?: { ready: boolean; missing: string[] }; lastSync?: number | null; home?: string; mcp?: string };

export function AgentPicker() {
  const { state, refresh } = useApp(), [info, setInfo] = useState<SetupInfo | null>(null), [error, setError] = useState<ApiError | null>(null), [checking, setChecking] = useState(false), website = state.on === 'website';
  const { signIn, job, error: signInError, clear } = useSignIn();
  const check = useCallback(async (fresh: boolean) => {
    setChecking(true);
    try { setInfo(await api<SetupInfo>(`/setup${fresh ? '?fresh=1' : ''}`)); setError(null); await refresh(); } catch (e) { setError(e as ApiError); } finally { setChecking(false); }
  }, [refresh]);
  useEffect(() => { void check(false); }, [check]);
  if (!info) return error ? <Problem error={error} onRetry={() => void check(true)} /> : <p className="quiet">Looking for agents{website ? '' : ' on this computer'}...</p>;

  const using = state.settings.agent === 'auto' ? state.agent?.id ?? 'manual' : state.settings.agent;
  const pick = async (agent: string) => { clear(); await api('/settings', { method: 'PUT', json: { agent, model: '' } }); await refresh(); };
  /** Whoever signs in to an agent wants to use it, so it is also picked. The window opens first: browsers want it to follow the click at once. */
  const start = async (id: string) => { const done = signIn(id); await pick(id); if (await done) await check(false); };
  const leave = async (id: string) => { await api(`/agents/${id}/sign-out`, { method: 'POST' }); await check(false); };
  const action = (a: AgentStatus) => (a.state === 'missing' ? a.help && <a className="btn btn-line btn-small" href={a.help} target="_blank" rel="noreferrer" aria-label={`How to install ${a.label}`}>How to install</a>
    : a.state === 'signed-out' ? info.here && !job && <Button small aria-label={`Sign in to ${a.label}`} onClick={() => void start(a.id)}>Sign in</Button>
    : website && a.id !== 'manual' && <Button small look="line" aria-label={`Disconnect ${a.label}`} onClick={() => void leave(a.id)}>Disconnect</Button>) || undefined;
  return (
    <div className="agents">
      <Choice label="Your agents" value={using} onChange={a => void pick(a)} options={info.agents.map(a => ({ value: a.id, label: a.label, disabled: a.state === 'missing', action: action(a), hint: a.state === 'signed-out' && !info.here ? 'Signed out. Sign in on the computer where it is installed.' : a.detail }))} />
      <JobPanel job={job} error={signInError} />
      {website ? <p className="hint">Free models may use what you say for training, so leave out company secrets. The connection lives in this page only and ends when you close it. The computer version can use your own Claude or ChatGPT plan.</p>
        : !job && <Button small look="line" disabled={checking} onClick={() => { clear(); void check(true); }}>{checking ? 'Checking...' : 'Check again'}</Button>}
    </div>
  );
}
