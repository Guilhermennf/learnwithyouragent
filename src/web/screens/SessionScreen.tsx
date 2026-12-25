import { useEffect, useMemo, useRef, useState } from 'react';
import { BLOCK_INFO, DRILL_INFO } from '../../shared/drills.ts';
import { BLOCKS, type Block, type Clip, type Job, type Lesson, type Session, type Talk, type Topic } from '../../shared/schema.ts';
import { sentences } from '../../shared/text.ts';
import { SpeakDrill } from '../components/drills.tsx';
import { ClipPlayer } from '../components/ClipPlayer.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { KeepList } from '../components/KeepList.tsx';
import { LessonPlayer } from '../components/LessonPlayer.tsx';
import { Reviewer } from '../components/Reviewer.tsx';
import { HeadphoneNote, Shadower } from '../components/Shadower.tsx';
import { SessionTape } from '../components/tape.tsx';
import { Button, clock, plural, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

export function SessionScreen() {
  const { state, refresh } = useApp(), [session, setSession] = useState<Session | null>(state.session), [finished, setFinished] = useState<number | null>(null), [error, setError] = useState<ApiError | null>(null);
  const [block, setBlock] = useState<Block>(() => BLOCKS.find(b => state.session?.done[b] === undefined) ?? 'keep');
  const began = useRef(Date.now()), [elapsed, setElapsed] = useState(0), save = useRef<(() => Promise<void>) | null>(null), [keeping, setKeeping] = useState(0);
  const unit = state.plan?.units[session?.unit ?? 0], { data: topics, reload } = useData<Topic[]>('/topics'), topic = topics?.find(t => t.id === unit?.topicId) ?? null;
  const { data: talks, reload: reloadTalks } = useData<Talk[]>('/talks'), mine = useMemo(() => talks?.filter(t => t.sessionId === session?.id) ?? [], [talks, session?.id]);

  useEffect(() => { began.current = Date.now(); setElapsed(0); const t = setInterval(() => setElapsed((Date.now() - began.current) / 1000), 1000); return () => clearInterval(t); }, [block]);
  useEffect(() => { if (block === 'keep' || block === 'listen') void reloadTalks(); scrollTo(0, 0); }, [block, reloadTalks]);
  useEffect(() => { if (!session && finished === null) go('/'); }, [session, finished]);
  if (finished !== null) return <Finished seconds={finished} />;
  if (!session || !unit) return null;

  const at = BLOCKS.indexOf(block), target = session.minutes[block] * 60, last = at === BLOCKS.length - 1;
  const advance = async () => {
    try {
      if (last) await save.current?.();
      const minutes = Math.min(240, (Date.now() - began.current) / 60_000);
      setSession(await api<Session>(`/sessions/${session.id}/block`, { json: { block, minutes } }));
      if (!last) return setBlock(BLOCKS[at + 1]);
      await api(`/sessions/${session.id}/finish`, { method: 'POST' });
      const all = await api<Talk[]>('/talks'), said = all.filter(t => t.sessionId === session.id).reduce((n, t) => n + t.spoken, 0);
      await refresh(); // the next screen names the next session
      setFinished(said);
    } catch (e) { setError(e as ApiError); }
  };

  return (
    <div className="session">
      <header className="session-top">
        <Button small look="plain" icon="close" onClick={() => { void refresh(); go('/'); }}>Leave</Button>
        <SessionTape minutes={session.minutes} done={session.done} at={block} />
        <span className="mono session-clock" data-over={elapsed > target}>{clock(elapsed)}<small> of {clock(target)}</small></span>
      </header>
      <main className="session-main" key={block}>
        <p className="session-kicker">{unit.title}</p>
        <h1>{block === 'speak' ? DRILL_INFO[session.drill].name : BLOCK_INFO[block].name}</h1>
        <p className="lead">{block === 'speak' ? DRILL_INFO[session.drill].how : BLOCK_INFO[block].how + '.'}</p>
        {block === 'recall' && <Reviewer limit={session.short ? 8 : Math.max(8, session.minutes.recall * 5)} onDone={() => void advance()} doneLabel="Go to listening" />}
        {block === 'listen' && topics && <ListenBlock topic={topic} title={unit.title} session={session} talks={talks ?? []} onLesson={reload} />}
        {block === 'speak' && topics && <SpeakDrill drill={session.drill} topic={topic} sessionId={session.id} short={session.short} />}
        {block === 'keep' && talks && <KeepList talks={mine} lesson={topic?.lesson ?? null} topicId={topic?.id ?? null} keeper={{ save, onCount: setKeeping }} />}
        <Problem error={error} />
      </main>
      <footer className="session-next">
        <p>{elapsed > target ? 'Time is up for this part. Finish what you are doing.' : `About ${plural(Math.max(1, Math.round((target - elapsed) / 60)), 'minute')} left in this part.`}</p>
        <Button icon={last ? 'check' : 'next'} onClick={() => void advance()}>{last ? (keeping ? `Keep ${plural(keeping, 'sentence')} and finish` : 'Finish session') : `Next: ${BLOCK_INFO[BLOCKS[at + 1]].name}`}</Button>
      </footer>
    </div>
  );
}

type Source = 'lesson' | 'phrases' | 'mine' | 'clip';
function ListenBlock({ topic, title, session, talks, onLesson }: { topic: Topic | null; title: string; session: Session; talks: Talk[]; onLesson: () => Promise<void> }) {
  const lesson = topic?.lesson ?? null, { data: clips } = useData<Clip[]>('/clips'), clip = clips?.find(c => c.topicId === topic?.id);
  const improved = talks.find(t => t.topicId === topic?.id && t.feedback?.improved)?.feedback?.improved, lines = useMemo(() => (improved ? sentences(improved).map(text => ({ text })) : []), [improved]);
  const phrases = useMemo(() => lesson?.phrases.map(p => ({ text: p.text, tip: p.tip })) ?? [], [lesson]);
  const preferred: Source = session.drill === 'talk' ? 'lesson' : session.drill === 'respond' && clip ? 'clip' : session.drill === '432' && lines.length ? 'mine' : 'phrases';
  const [chosen, setChosen] = useState<Source | null>(null), source = chosen ?? preferred;
  if (!lesson) return <WriteLesson topic={topic} title={title} onDone={onLesson} />;
  const options: { id: Source; label: string }[] = [{ id: 'lesson', label: 'Watch the lesson' }, { id: 'phrases', label: 'Shadow the sentences' }, ...(lines.length ? [{ id: 'mine' as const, label: 'Shadow your last talk' }] : []), ...(clip ? [{ id: 'clip' as const, label: 'Shadow a real speaker' }] : [])];
  return (
    <>
      <div className="picker" role="group" aria-label="What to listen to">{options.map(o => <Button small key={o.id} look={source === o.id ? 'solid' : 'line'} onClick={() => setChosen(o.id)}>{o.label}</Button>)}</div>
      {source === 'lesson' && <LessonPlayer lesson={lesson} onEnd={() => { if (!chosen) setChosen('phrases'); }} />}
      {source === 'phrases' && <><Shadower key="phrases" lines={phrases} topicId={topic!.id} sessionId={session.id} /><HeadphoneNote /></>}
      {source === 'mine' && <Shadower key="mine" lines={lines} topicId={topic!.id} sessionId={session.id} />}
      {source === 'clip' && clip && <ClipPlayer clip={clip} sessionId={session.id} />}
    </>
  );
}

export function WriteLesson({ topic, title, onDone, again }: { topic: Topic | null; title: string; onDone: () => Promise<void> | void; again?: boolean }) {
  const { run, job, error } = useJob<Lesson>();
  const write = async () => { if (topic && await run(() => api<Job>(`/topics/${topic.id}/lesson`, { method: 'POST' }))) await onDone(); };
  return (
    <div className="write-lesson">
      {!again && <p>There is no lesson about {title} yet. Your agent can write one for your level in about half a minute.</p>}
      <JobPanel job={job} error={error} onRetry={() => void write()} />
      {!job && !error && <Button look={again ? 'line' : 'solid'} icon="spark" onClick={() => void write()}>{again ? 'Write this lesson again' : 'Write the lesson'}</Button>}
    </div>
  );
}

function Finished({ seconds }: { seconds: number }) {
  const { state } = useApp(), short = seconds < 60, number = short ? Math.round(seconds) : Math.round(seconds / 6) / 10, unit = short ? 'second' : 'minute';
  return (
    <main className="finished">
      <h1>Session done.</h1>
      <p className="finished-number"><strong className="mono">{number}</strong> {number === 1 ? unit : `${unit}s`} of your own voice</p>
      <p>{state.next ? <>Next time: <strong>{state.next.title}</strong>, {DRILL_INFO[state.next.drill].name.toLowerCase()}.</> : 'That was the last session of this plan. Plan the next topics when you are ready.'} It waits for you, whenever you come back.</p>
      <div className="row"><Button icon="today" onClick={() => go('/')}>Back to today</Button><Button look="line" onClick={() => go('/progress')}>Listen to your recordings</Button></div>
    </main>
  );
}
