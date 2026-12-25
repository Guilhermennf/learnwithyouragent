import { useState } from 'react';
import { blockMinutes, DRILL_INFO } from '../../shared/drills.ts';
import type { Session } from '../../shared/schema.ts';
import { SessionTape } from '../components/tape.tsx';
import { Button, Icon, Notice, PageHead, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';
import { Setup } from './Setup.tsx';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'], NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function Today() {
  const backup = saveFile('/api/export/backup');
  const { state, refresh } = useApp(), { next, plan, session, week } = state, [error, setError] = useState<ApiError | null>(null), [replan, setReplan] = useState(false);
  const start = async (short: boolean) => { try { await api<Session>('/sessions', { json: { short } }); await refresh(); go('/session'); } catch (e) { setError(e as ApiError); } };
  if (replan) return <Setup onClose={() => setReplan(false)} />;
  const now = new Date(Date.now() - 4 * 3_600_000), today = (now.getDay() + 6) % 7, doneToday = week.days[today], cards = state.due + state.fresh; // the day ends at four in the morning

  return (
    <>
      <PageHead title="Today" over={now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} />

      {state.backupDue && <Notice action={<a className="btn btn-small" {...backup} onClick={async e => { await backup.onClick(e); await refresh(); }}>Save a backup</a>}>It is time to save a backup. Some browsers clear a website that you do not open for a week.</Notice>}

      {next && plan ? (
        <section className="card hero">
          <p className="over">Topic {next.unit + 1} of {plan.units.length}, session {next.step + 1} of {next.steps}</p>
          <h2>{next.title}</h2>
          <p className="lead"><strong>{DRILL_INFO[next.drill].name}.</strong> {DRILL_INFO[next.drill].how}</p>
          <SessionTape minutes={session?.minutes ?? blockMinutes(state.profile!.minutes, false, cards > 0)} done={session?.done} />
          <Problem error={error} />
          <div className="row">
            {session ? <Button icon="play" onClick={() => go('/session')}>Continue session</Button> : <Button icon="play" onClick={() => void start(false)}>{doneToday ? 'Do one more' : 'Start session'}</Button>}
            {!session && state.profile!.minutes > 10 && <Button look="line" onClick={() => void start(true)}>Only 10 minutes</Button>}
          </div>
          {doneToday && <p className="hero-done"><Icon name="check" size={18} /> You already trained today.</p>}
        </section>
      ) : (
        <section className="card hero">
          <h2>You finished every topic in this plan.</h2>
          <p className="lead">Your agent can now plan the next ones, using what you said and the corrections you got.</p>
          <div className="row"><Button icon="spark" onClick={() => setReplan(true)}>Plan the next topics</Button></div>
        </section>
      )}

      <div className="duo">
        <section className="card" aria-label="This week">
          <p className="number number-voice"><strong>{week.minutes}</strong> {week.minutes === 1 ? 'minute' : 'minutes'} of your own voice this week</p>
          <ol className="week">{DAYS.map((d, i) => <li key={i} data-on={week.days[i]} data-today={i === today}><i>{week.days[i] && <Icon name="check" size={16} />}</i><span aria-hidden="true">{d}</span><span className="sr">{NAMES[i]}: {week.days[i] ? 'done' : 'no session'}</span></li>)}</ol>
        </section>
        <section className="card">
          <p className="number"><strong>{cards}</strong> {cards === 1 ? 'card' : 'cards'} to say today</p>
          {cards > 0 ? <div className="row"><Button look="tint" icon="cards" onClick={() => go('/review')}>Review now</Button></div> : <p className="hint">They come back right before you would forget them.</p>}
        </section>
      </div>

      {plan && <>
        <section>
          <header className="section-head"><h2>Your plan</h2><Button small look="plain" onClick={() => setReplan(true)}>Change</Button></header>
          <ol className="group plan-list">
            {plan.units.map((u, i) => {
              const at = next ? next.unit : plan.units.length, done = i < at, here = i === at;
              return (
                <li key={u.topicId}>
                  <a href={`#/topics/${encodeURIComponent(u.topicId)}`}>
                    <span><strong>{u.title}</strong><small>{u.outcome}</small></span>
                    <span className="plan-steps" role="img" aria-label={done ? 'Done' : here ? `${next!.step} of ${next!.steps} sessions` : 'Not started'}>{Array.from({ length: next?.steps ?? state.profile!.sessionsPerUnit }, (_, k) => <i key={k} data-on={done || (here && k < next!.step)} />)}</span>
                    <Icon name="chevron" size={18} />
                  </a>
                </li>
              );
            })}
          </ol>
        </section>
        {plan.focus.length > 0 && <section><h2>Work on this every day</h2><ul className="group focus">{plan.focus.map(f => <li key={f.name}><strong>{f.name}</strong><span>{f.why}</span></li>)}</ul></section>}
      </>}
    </>
  );
}
