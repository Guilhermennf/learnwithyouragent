// How much of the learner's AI is used up, on every screen: at the end of the sidebar on a computer, and as a small ring
// at the top on a phone and in a session. One press shows all of it.
import { useState } from 'react';
import { date, number, short, t } from '../../shared/i18n.ts';
import type { Count, Limit, Usage } from '../../shared/schema.ts';
import { SERVICES } from '../../shared/services.ts';
import { useUsage } from '../lib/usage.ts';
import { Icon, Sheet } from './ui.tsx';

/** Limits have the names that the services use themselves. */
function nameOf({ minutes, only }: Limit) {
  const days = (minutes ?? 0) / 1440, name = !minutes ? t('Limit') : days < 1 ? t('{n}-hour limit', { n: Math.round(days * 24) }) : days === 1 ? t('Daily limit') : days === 7 ? t('Weekly limit') : t('{n}-day limit', { n: Math.round(days) });
  return only ? `${name} (${only})` : name;
}
const percent = (l: Limit) => t('{n}% used', { n: number(l.used) });
/** Today the time is enough. */
const startsAgain = ({ resets }: Limit) => resets && t('Starts again: {when}', { when: date(resets, { ...(new Date(resets).toDateString() === new Date().toDateString() ? {} : { weekday: 'short', day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' }) });
/** The one that ends first says it for all. A limit for one model may be about another model than ours. */
const first = (all: Limit[]) => (all.some(l => !l.only) ? all.filter(l => !l.only) : all).toSorted((a, b) => b.used - a.used)[0] as Limit | undefined;
const Bar = ({ of, quiet }: { of: Limit; quiet?: boolean }) => <progress value={of.used} max={100} data-low={of.used >= 80} aria-label={nameOf(of)} aria-hidden={quiet} />;

export function UsageMeter({ small }: { small?: boolean }) {
  const usage = useUsage(), [open, setOpen] = useState(false);
  if (!usage) return null;
  const top = first(usage.limits), tokens = t('{n} tokens today', { n: short(usage.today.tokens) });
  return <>
    {small ? (
      <button type="button" className="usage-mark" aria-haspopup="dialog" aria-label={`${usage.label}: ${top ? percent(top) : tokens}`} onClick={() => setOpen(true)}>
        {top ? <svg className="ring" viewBox="0 0 24 24" data-low={top.used >= 80} aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="9.5" pathLength={100} strokeDasharray={`${top.used} 100`} /></svg> : <Icon name="spark" size={18} />}
        <span className="mono">{top ? `${number(top.used)}%` : short(usage.today.tokens)}</span>
      </button>
    ) : (
      <button type="button" className="usage" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span><strong>{usage.label}</strong>{top && <span className="mono">{percent(top)}</span>}</span>
        {top && <Bar of={top} quiet />}
        <small>{top ? (top.used >= 80 && startsAgain(top)) || nameOf(top) : tokens}</small>
      </button>
    )}
    {open && <UsageSheet usage={usage} onClose={() => setOpen(false)} />}
  </>;
}

function UsageSheet({ usage, onClose }: { usage: Usage; onClose: () => void }) {
  const { agent, label, limits, today, week, page } = usage, demo = agent === 'demo', local = SERVICES.some(s => s.local && s.id === agent);
  const counted = (name: string, c: Count) => <div className="setting"><span>{name}<small>{t('{count} requests', { count: c.requests })}</small></span><strong className="mono">{t('{n} tokens', { n: short(c.tokens) })}</strong></div>;
  return (
    <Sheet title={t('AI usage')} onClose={onClose}>
      <section>
        <h3>{label}</h3>
        {limits.length > 0 && <div className="card">{limits.map((l, i) => <div className="loading" key={i}><p><strong>{nameOf(l)}</strong><span className="mono">{percent(l)}</span></p><Bar of={l} />{l.resets && <small>{startsAgain(l)}</small>}</div>)}</div>}
        <p className="hint">{demo ? t('This is an example. In the app, your own AI tells its numbers here.') : limits.length ? t('These numbers come from {service}. They count everything you do with it, also outside of this app.', { service: label }) : local ? t('It runs on your computer, so there is no limit.') : t('{service} does not tell apps how much of your plan is used. So this app only counts its own tokens.', { service: label })}</p>
      </section>
      {week.requests > 0 && <section>
        <h3>{t('In this app')}</h3>
        <div className="card">{counted(t('Today'), today)}{counted(t('Last 7 days'), week)}</div>
        <p className="hint">{t('A token is a piece of a word. AIs count what they read and write in tokens.')}</p>
      </section>}
      {!demo && <div className="row"><a className="btn btn-tint" href="#/settings" onClick={onClose}>{t('Choose another AI')}</a>{page && <a className="btn btn-plain" href={page} target="_blank" rel="noreferrer">{t('Manage usage')}</a>}</div>}
    </Sheet>
  );
}
