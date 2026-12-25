import { useState } from 'react';
import { blockMinutes, DRILL_INFO } from '../../shared/drills.ts';
import type { Session } from '../../shared/schema.ts';
import { SessionTape } from '../components/tape.tsx';
import { Button, Icon, plural, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp } from '../lib/app.tsx';
import { Setup } from './Setup.tsx';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'], NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function Today() {
  const { state, refresh } = useApp(), { next, plan, session, week } = state, [error, setError] = useState<ApiError | null>(null), [replan, setReplan] = useState(false);
  const start = async (short: boolean) => { try { await api<Session>('/sessions', { json: { short } }); await refresh(); go('/session'); } catch (e) { setError(e as ApiError); } };
  if (replan) return <Setup onClose={() => setReplan(false)} />;
  const today = (new Date(Date.now() - 4 * 3_600_000).getDay() + 6) % 7, doneToday = week.days[today];

  return (
    <div className="today">
      {next && plan ? (
        <section className="today-main">
          <p className="mono today-where">Topic {next.unit + 1} of {plan.units.length}, session {next.step + 1} of {next.steps}</p>
          <h1>{next.title}</h1>
          <p className="lead"><strong>{DRILL_INFO[next.drill].name}.</strong> {DRILL_INFO[next.drill].how}</p>
          <SessionTape minutes={session?.minutes ?? blockMinutes(state.profile!.minutes, false, state.due + state.fresh > 0)} done={session?.done} />
          <Problem error={error} />
          <div className="row">
            {session ? <Button icon="play" onClick={() => go('/session')}>Continue session</Button> : <Button icon="play" onClick={() => void start(false)}>{doneToday ? 'Do one more' : 'Start session'}</Button>}
            {!session && state.profile!.minutes > 10 && <Button look="line" onClick={() => void start(true)}>Only 10 minutes</Button>}
          </div>
          {doneToday && <p><Icon name="check" size={18} /> You already trained today.</p>}
        </section>
      ) : (
        <section className="today-main">
          <h1>You finished every topic in this plan.</h1>
          <p className="lead">Your agent can now plan the next ones, using what you said and the corrections you got.</p>
          <div className="row"><Button icon="spark" onClick={() => setReplan(true)}>Plan the next topics</Button></div>
        </section>
      )}

      <section className="week" aria-label="This week">
        <p className="week-number"><strong className="mono">{week.minutes}</strong> {week.minutes === 1 ? 'minute' : 'minutes'} of your own voice this week</p>
        <ol>{DAYS.map((d, i) => <li key={i} data-on={week.days[i]} data-today={i === today}><i>{week.days[i] && <Icon name="check" size={14} />}</i><span aria-hidden="true">{d}</span><span className="sr">{NAMES[i]}: {week.days[i] ? 'done' : 'no session'}</span></li>)}</ol>
        {(state.due > 0 || state.fresh > 0) && <Button look="line" icon="cards" onClick={() => go('/review')}>Review {plural(state.due + state.fresh, 'card')}</Button>}
      </section>

      {plan && (
        <section className="plan">
          <header><h2>Your plan</h2><Button small look="plain" onClick={() => setReplan(true)}>Change plan</Button></header>
          <ol>
            {plan.units.map((u, i) => {
              const at = next ? next.unit : plan.units.length, done = i < at, now = i === at;
              return (
                <li key={u.topicId} data-done={done} data-now={now}>
                  <a href={`#/topics/${encodeURIComponent(u.topicId)}`}><strong>{u.title}</strong><span>{u.outcome}</span></a>
                  <span className="plan-steps" aria-label={done ? 'Done' : now ? `${next!.step} of ${next!.steps} sessions` : 'Not started'}>{Array.from({ length: next?.steps ?? state.profile!.sessionsPerUnit }, (_, k) => <i key={k} data-on={done || (now && k < next!.step)} />)}</span>
                </li>
              );
            })}
          </ol>
          <ul className="focus">{plan.focus.map(f => <li key={f.name}><strong>{f.name}.</strong> {f.why}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
