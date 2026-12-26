import { useEffect, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import type { Job } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useSignIn } from '../lib/app.tsx';
import { Button, Problem } from './ui.tsx';

/** What your agent is doing right now. In copy-and-paste mode it carries the request out and the answer back in. */
export function JobPanel({ job, error, onRetry }: { job: Job | null; error?: ApiError | null; onRetry?: () => void }) {
  const { state } = useApp(), [now, setNow] = useState(Date.now());
  useEffect(() => { if (!job) return; const tick = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(tick); }, [!job]);
  // The demo has no AI, so trying again would never help. The talks of the invented learner show what an answer looks like.
  if (!job && error && state.on === 'demo') return <Problem error={error} onRetry={() => go('/progress')} action={t('See an example')} />;
  if (!job) return !error ? null : error.signIn && onRetry ? <SignedOut agent={error.signIn} error={error} onDone={onRetry} /> : <Problem error={error} onRetry={onRetry} />;
  const cancel = () => void api(`/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
  if (job.status === 'paste') return <PasteJob key={job.prompt} job={job} onCancel={cancel} />;
  const seconds = Math.max(0, Math.round((now - job.startedAt) / 1000));
  return (
    <div className="job" role="status">
      <span className="job-bars" aria-hidden="true"><i /><i /></span>
      <p><strong>{job.label}</strong><small>{job.note ?? <>{job.agent && `${job.agent} · `}{t('{n} s', { n: seconds })}{seconds > 45 && ` · ${t('Long answers can take a minute or two.')}`}</>}</small></p>
      <Button small look="plain" onClick={cancel}>{t('Cancel')}</Button>
    </div>
  );
}

/** The agent was signed out in the middle of something. One button fixes it, and then the same request runs again. */
function SignedOut({ agent, error, onDone }: { agent: string; error: ApiError; onDone: () => void }) {
  const { refresh } = useApp(), { signIn, job, error: again } = useSignIn();
  const go = async () => { if (await signIn(agent)) { await refresh(); onDone(); } };
  return job ? <JobPanel job={job} /> : <Problem error={again ?? error} onRetry={() => void go()} action={t('Sign in')} />;
}

function PasteJob({ job, onCancel }: { job: Job; onCancel: () => void }) {
  const [text, setText] = useState(''), [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(job.prompt!); setCopied(true); } catch { setCopied(false); } };
  return (
    <div className="paste">
      <p><strong>{job.label}</strong></p>
      {job.note && <p className="problem" role="alert">{job.note}</p>}
      <ol>
        <li>
          <p>{t('Copy this request and send it to your chatbot.')}</p>
          <textarea readOnly rows={4} dir="ltr" value={job.prompt} aria-label={t('Request for your chatbot')} onFocus={e => e.target.select()} />
          <Button small look={copied ? 'line' : 'solid'} icon={copied ? 'check' : undefined} onClick={copy}>{copied ? t('Copied') : t('Copy request')}</Button>
        </li>
        <li>
          <p>{t('Paste the whole answer here.')}</p>
          <textarea rows={4} dir="ltr" value={text} onChange={e => setText(e.target.value)} aria-label={t('Answer from your chatbot')} placeholder="{ ... }" />
          <div className="row"><Button small disabled={!text.trim()} onClick={() => void api(`/jobs/${job.id}/answer`, { json: { text } })}>{t('Use this answer')}</Button><Button small look="plain" onClick={onCancel}>{t('Cancel')}</Button></div>
        </li>
      </ol>
    </div>
  );
}
