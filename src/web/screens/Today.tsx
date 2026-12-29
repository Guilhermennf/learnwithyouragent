import { useState } from 'react';
import { blockMinutes, DRILL_INFO } from '../../shared/drills.ts';
import { date, number, t } from '../../shared/i18n.ts';
import type { Session } from '../../shared/schema.ts';
import { PageHead } from '../components/PageHead.tsx';
import { SessionTape } from '../components/tape.tsx';
import { Button, Icon, Problem, Rich } from '../components/ui.tsx';
import { UpdateNotice } from '../components/Update.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp } from '../lib/app.tsx';
import { Setup } from './Setup.tsx';

/** 0 is Monday. */
const weekday = (i: number, style: 'narrow' | 'long') => date(new Date(2024, 0, 1 + i), { weekday: style });

export function Today({ onChat }: { /** opens the chat, where people say what should change */ onChat: () => void }) {
  const { state, refresh } = useApp(), { next, plan, session, week } = state, [error, setError] = useState<ApiError | null>(null), [replan, setReplan] = useState(false);
  const start = async (short: boolean) => { try { await api<Session>('/sessions', { json: { short } }); await refresh(); go('/session'); } catch (e) { setError(e as ApiError); } };
  if (replan) return <Setup onClose={() => setReplan(false)} />;
  const now = new Date(Date.now() - 4 * 3_600_000), today = (now.getDay() + 6) % 7, doneToday = week.days[today], cards = state.due + state.fresh; // the day ends at four in the morning
  const topics = (plan?.units ?? []).map((u, i) => ({ ...u, i })).filter(u => !u.left);

  return (
    <>
      <PageHead title={t('Today')} over={date(now, { weekday: 'long', day: 'numeric', month: 'long' })} />
      {state.on === 'computer' && <UpdateNotice />}

      {next && plan ? (
        <section className="card hero">
          <p className="over">{t('Topic {n} of {all}', { n: topics.findIndex(u => u.i === next.unit) + 1, all: topics.length })} · {t('Session {n} of {all}', { n: next.step + 1, all: next.steps })}</p>
          <h2 dir="auto">{next.title}</h2>
          <p className="lead"><strong>{t(DRILL_INFO[next.drill].name)}.</strong> {t(DRILL_INFO[next.drill].how)}</p>
          <SessionTape minutes={session?.minutes ?? blockMinutes(state.profile!.minutes, false, cards > 0)} done={session?.done} />
          <Problem error={error} />
          <div className="row">
            {session ? <Button icon="play" onClick={() => go('/session')}>{t('Continue session')}</Button> : <Button icon="play" onClick={() => void start(false)}>{doneToday ? t('Do one more') : t('Start session')}</Button>}
            {!session && state.profile!.minutes > 10 && <Button look="line" onClick={() => void start(true)}>{t('Only 10 minutes')}</Button>}
          </div>
          {doneToday && <p className="hero-done"><Icon name="check" size={18} /> {t('You already trained today.')}</p>}
        </section>
      ) : (
        <section className="card hero">
          <h2>{t('You finished every topic in this plan.')}</h2>
          <p className="lead">{t('Your AI can now plan the next ones, using what you said and the corrections you got.')}</p>
          <div className="row"><Button icon="spark" onClick={() => setReplan(true)}>{t('Plan the next topics')}</Button></div>
        </section>
      )}

      <div className="duo">
        <section className="card" aria-label={t('This week')}>
          <p className="number number-voice"><Rich parts={{ n: x => <strong>{x}</strong> }}>{t('<n>{number}</n> minutes of your own voice this week', { count: week.minutes, number: number(week.minutes) })}</Rich></p>
          <ol className="week">{week.days.map((done, i) => <li key={i} data-on={done} data-today={i === today}><i>{done && <Icon name="check" size={16} />}</i><span aria-hidden="true">{weekday(i, 'narrow')}</span><span className="sr">{weekday(i, 'long')}: {done ? t('done') : t('no session')}</span></li>)}</ol>
        </section>
        <section className="card">
          <p className="number"><Rich parts={{ n: x => <strong>{x}</strong> }}>{t('<n>{number}</n> cards to say today', { count: cards, number: number(cards) })}</Rich></p>
          {cards > 0 ? <div className="row"><Button look="tint" icon="cards" onClick={() => go('/review')}>{t('Review now')}</Button></div> : <p className="hint">{t('They come back right before you would forget them.')}</p>}
        </section>
      </div>

      {plan && <>
        <section>
          <header className="section-head"><h2>{t('Your plan')}</h2><Button small look="plain" icon="chat" onClick={onChat}>{t('Change')}</Button></header>
          <ol className="group plan-list">
            {topics.map(({ i, ...u }) => {
              const at = next ? next.unit : plan.units.length, done = i < at, here = i === at;
              return (
                <li key={i}>
                  <a href={`#/topics/${encodeURIComponent(u.topicId)}`}>
                    <span><strong dir="auto">{u.title}</strong><small dir="auto">{u.outcome}</small></span>
                    <span className="plan-steps" role="img" aria-label={done ? t('Done') : here ? t('{n} of {all} sessions', { n: next!.step, all: next!.steps }) : t('Not started')}>{Array.from({ length: next?.steps ?? state.profile!.sessionsPerUnit }, (_, k) => <i key={k} data-on={done || (here && k < next!.step)} />)}</span>
                    <Icon name="chevron" size={18} />
                  </a>
                </li>
              );
            })}
          </ol>
        </section>
        {plan.focus.length > 0 && <section><h2>{t('Work on this every day')}</h2><ul className="group focus">{plan.focus.map(f => <li key={f.name}><strong dir="auto">{f.name}</strong><span dir="auto">{f.why}</span></li>)}</ul></section>}
      </>}
    </>
  );
}
