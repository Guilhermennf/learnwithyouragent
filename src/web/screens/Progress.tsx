import type { Talk } from '../../shared/schema.ts';
import { Empty, PageHead, Problem } from '../components/ui.tsx';
import { useApp, useData } from '../lib/app.tsx';
import { TalkList } from './Topics.tsx';

export function Progress() {
  const { data, error, reload } = useData<{ weekly: { from: number; minutes: number }[]; talks: Talk[] }>('/progress'), { state } = useApp();
  const spoken = data?.talks.filter(t => t.wpm > 0 && t.mode !== 'human' && t.mode !== 'write') ?? [];
  const early = average(spoken.slice(-5)), late = average(spoken.slice(0, 5));
  return (
    <>
      <PageHead title="Progress" lead="One number matters here: minutes of your own voice." />
      <Problem error={error} onRetry={reload} />
      {data && <div className="card"><Weeks weeks={data.weekly} /></div>}
      {spoken.length >= 6 && early && late && (
        <section>
          <h2>How your speech changed</h2>
          <div className="card"><table className="change"><thead><tr><th scope="col">Average of 5 talks</th><th scope="col">First</th><th scope="col">Latest</th></tr></thead>
            <tbody>
              <tr><th scope="row">Words a minute</th><td className="mono">{Math.round(early.wpm)}</td><td className="mono">{Math.round(late.wpm)}</td></tr>
              <tr><th scope="row">Long pauses per minute</th><td className="mono">{early.pauses.toFixed(1)}</td><td className="mono">{late.pauses.toFixed(1)}</td></tr>
            </tbody></table></div>
          <p className="hint">Conversation in English usually runs at 120 to 160 words a minute. Clear beats fast.</p>
        </section>
      )}
      {data && <section><h2>Your recordings</h2>{data.talks.length ? <TalkList talks={data.talks} onChange={reload} /> : <Empty title="Nothing recorded yet."><p>{state.next ? `Your first talk is about "${state.next.title}".` : 'Start a session and say something.'}</p></Empty>}</section>}
    </>
  );
}

/** Minutes per week. Only the best week and this one carry a number; the others show theirs on hover, on focus and in the table. */
function Weeks({ weeks }: { weeks: { from: number; minutes: number }[] }) {
  const last = weeks.length - 1, top = Math.max(...weeks.map(w => w.minutes)), best = top > 0 ? weeks.findIndex(w => w.minutes === top) : -1;
  const step = [2, 5, 10, 20, 30, 60, 120].find(s => top <= s * 3) ?? 240, lines = Math.max(1, Math.ceil(top / step)), max = step * lines;
  const name = (i: number) => (i === last ? 'This week' : new Date(weeks[i].from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
  return (
    <figure className="weeks">
      <figcaption>Minutes you spoke, week by week</figcaption>
      <div className="weeks-plot">
        {Array.from({ length: lines + 1 }, (_, i) => <span className="weeks-line" key={i} style={{ bottom: `${i / lines * 100}%` }} aria-hidden="true"><small className="mono">{i * step}</small></span>)}
        <ol>
          {weeks.map((w, i) => (
            <li key={w.from} tabIndex={0} aria-label={`${name(i)}: ${w.minutes} minutes`}>
              <i style={{ height: `${w.minutes / max * 100}%` }}>{(i === last || i === best) && <b>{w.minutes}</b>}</i>
              <span className="weeks-tip" aria-hidden="true"><strong>{w.minutes} min</strong> {name(i)}</span>
              <span className="weeks-name" aria-hidden="true">{name(i)}</span>
            </li>
          ))}
        </ol>
      </div>
      <details><summary>Show as a table</summary>
        <table className="change"><thead><tr><th scope="col">Week from</th><th scope="col">Minutes</th></tr></thead><tbody>{weeks.map((w, i) => <tr key={w.from}><th scope="row">{name(i)}</th><td className="mono">{w.minutes}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}

const average = (talks: Talk[]) => talks.length ? { wpm: talks.reduce((n, t) => n + t.wpm, 0) / talks.length, pauses: talks.reduce((n, t) => n + t.pauses / Math.max(0.2, t.seconds / 60), 0) / talks.length } : null;
