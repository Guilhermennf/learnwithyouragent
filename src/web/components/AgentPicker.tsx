import { useCallback, useEffect, useState } from 'react';
import type { AgentStatus, Job } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useJob } from '../lib/app.tsx';
import { JobPanel } from './JobPanel.tsx';
import { Button, Choice, Problem } from './ui.tsx';

export type SetupInfo = { agents: AgentStatus[]; /** this page runs on the same computer as the agents */ here: boolean; voices: { id: string; label: string }[]; video: { ready: boolean; missing: string[] }; lastSync: number | null; home: string; mcp: string };

export function AgentPicker() {
  const { state, refresh } = useApp(), [info, setInfo] = useState<SetupInfo | null>(null), [error, setError] = useState<ApiError | null>(null), [checking, setChecking] = useState(false);
  const { run, job, error: signInError, clear } = useJob<AgentStatus>();
  const check = useCallback(async (fresh: boolean) => {
    setChecking(true);
    try { setInfo(await api<SetupInfo>(`/setup${fresh ? '?fresh=1' : ''}`)); setError(null); await refresh(); } catch (e) { setError(e as ApiError); } finally { setChecking(false); }
  }, [refresh]);
  useEffect(() => { void check(false); }, [check]);
  if (!info) return error ? <Problem error={error} onRetry={() => void check(true)} /> : <p className="quiet">Looking for agents on this computer...</p>;

  const using = state.settings.agent === 'auto' ? state.agent?.id ?? 'manual' : state.settings.agent;
  const pick = async (agent: string) => { clear(); await api('/settings', { method: 'PUT', json: { agent, model: '' } }); await refresh(); };
  /** Whoever signs in to an agent wants to use it, so it is also picked. */
  const signIn = async (id: string) => { await pick(id); if (await run(() => api<Job>(`/agents/${id}/sign-in`, { method: 'POST' }))) await check(false); };
  const action = (a: AgentStatus) => (a.state === 'missing' ? a.help && <a className="btn btn-line btn-small" href={a.help} target="_blank" rel="noreferrer" aria-label={`How to install ${a.label}`}>How to install</a>
    : a.state === 'signed-out' && info.here && !job && <Button small aria-label={`Sign in to ${a.label}`} onClick={() => void signIn(a.id)}>Sign in</Button>) || undefined;
  return (
    <div className="agents">
      <Choice label="Your agents" value={using} onChange={a => void pick(a)} options={info.agents.map(a => ({ value: a.id, label: a.label, disabled: a.state === 'missing', action: action(a), hint: a.state === 'signed-out' && !info.here ? 'Signed out. Sign in on the computer where it is installed.' : a.detail }))} />
      <JobPanel job={job} error={signInError} />
      {!job && <Button small look="line" disabled={checking} onClick={() => { clear(); void check(true); }}>{checking ? 'Checking...' : 'Check again'}</Button>}
    </div>
  );
}
