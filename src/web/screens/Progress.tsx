import { number, t } from '../../shared/i18n.ts';
import type { Talk } from '../../shared/schema.ts';
import { PageHead } from '../components/PageHead.tsx';
import { day, Empty, Problem } from '../components/ui.tsx';
import { useApp, useData } from '../lib/app.tsx';
import { TalkList } from './Topics.tsx';

export function Progress() {
  const { data, error, reload } = useData<{ weekly: { from: number; minutes: number }[]; talks: Talk[] }>('/progress'), { state } = useApp();
  const spoken = data?.talks.filter(x => x.wpm > 0 && x.mode !== 'human' && x.mode !== 'write') ?? [];
  const early = average(spoken.slice(-5)), late = average(spoken.slice(0, 5));
  return (
    <>
      <PageHead title={t('Progress')} lead={t('One number matters here: minutes of your own voice.')} />
      <Problem error={error} onRetry={reload} />
      {data && <div className="card"><Weeks weeks={data.weekly} /></div>}
      {spoken.length >= 6 && early && late && (
        <section>
          <h2>{t('How your speech changed')}</h2>
          <div className="card"><table className="change"><thead><tr><th scope="col">{t('Average of 5 talks')}</th><th scope="col">{t('First')}</th><th scope="col">{t('Latest')}</th></tr></thead>
            <tbody>
              <tr><th scope="row">{t('Words a minute')}</th><td className="mono">{number(early.wpm)}</td><td className="mono">{number(late.wpm)}</td></tr>
              <tr><th scope="row">{t('Long pauses a minute')}</th><td className="mono">{number(early.pauses, 1)}</td><td className="mono">{number(late.pauses, 1)}</td></tr>
            </tbody></table></div>
          {state.profile?.target.code.startsWith('en') && <p className="hint">{t('Conversation in English usually runs at 120 to 160 words a minute. Clear beats fast.')}</p>}
        </section>
      )}
      {data && <section><h2>{t('Your recordings')}</h2>{data.talks.length ? <TalkList talks={data.talks} onChange={reload} /> : <Empty title={t('Nothing recorded yet.')}><p>{t('Start a session and say something.')}</p></Empty>}</section>}
    </>
  );
}

/** Minutes per week. Only the best week and this one carry a number; the others show theirs on hover, on focus and in the table. */
function Weeks({ weeks }: { weeks: { from: number; minutes: number }[] }) {
  const last = weeks.length - 1, top = Math.max(...weeks.map(w => w.minutes)), best = top > 0 ? weeks.findIndex(w => w.minutes === top) : -1;
  const step = [2, 5, 10, 20, 30, 60, 120].find(s => top <= s * 3) ?? 240, lines = Math.max(1, Math.ceil(top / step)), max = step * lines;
  const name = (i: number) => (i === last ? t('This week') : day(weeks[i].from)), said = (w: { minutes: number }) => number(w.minutes, Number.isInteger(w.minutes) ? 0 : 1);
  return (
    <figure className="weeks">
      <figcaption>{t('Minutes you spoke, week by week')}</figcaption>
      <div className="weeks-plot">
        {Array.from({ length: lines + 1 }, (_, i) => <span className="weeks-line" key={i} style={{ bottom: `${i / lines * 100}%` }} aria-hidden="true"><small className="mono">{i * step}</small></span>)}
        <ol>
          {weeks.map((w, i) => (
            <li key={w.from} tabIndex={0} aria-label={`${name(i)}: ${t('{n} min', { n: said(w) })}`}>
              <i style={{ height: `${w.minutes / max * 100}%` }}>{(i === last || i === best) && <b>{said(w)}</b>}</i>
              <span className="weeks-tip" aria-hidden="true"><strong>{t('{n} min', { n: said(w) })}</strong> {name(i)}</span>
              <span className="weeks-name" aria-hidden="true">{name(i)}</span>
            </li>
          ))}
        </ol>
      </div>
      <details><summary>{t('Show as a table')}</summary>
        <table className="change"><thead><tr><th scope="col">{t('Week from')}</th><th scope="col">{t('Minutes')}</th></tr></thead><tbody>{weeks.map((w, i) => <tr key={w.from}><th scope="row">{name(i)}</th><td className="mono">{said(w)}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}

const average = (talks: Talk[]) => talks.length ? { wpm: talks.reduce((n, x) => n + x.wpm, 0) / talks.length, pauses: talks.reduce((n, x) => n + x.pauses / Math.max(0.2, x.seconds / 60), 0) / talks.length } : null;
