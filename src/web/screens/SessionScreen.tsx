import { useEffect, useMemo, useRef, useState } from 'react';
import { BLOCK_INFO, DRILL_INFO } from '../../shared/drills.ts';
import { number, t } from '../../shared/i18n.ts';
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
import { Button, Choice, clock, Problem, Rich } from '../components/ui.tsx';
import { UsageMeter } from '../components/Usage.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

export function SessionScreen() {
  const { state, refresh } = useApp(), [session, setSession] = useState<Session | null>(state.session), [finished, setFinished] = useState<number | null>(null), [error, setError] = useState<ApiError | null>(null);
  const [block, setBlock] = useState<Block>(() => BLOCKS.find(b => state.session?.done[b] === undefined) ?? 'keep');
  const began = useRef(Date.now()), [elapsed, setElapsed] = useState(0), save = useRef<(() => Promise<void>) | null>(null), [keeping, setKeeping] = useState(0);
  const [unit] = useState(state.plan?.units[session?.unit ?? 0]); // the plan can change in the chat while a session runs, and this session stays what it is
  const { data: topics, reload } = useData<Topic[]>('/topics'), topic = topics?.find(x => x.id === unit?.topicId) ?? null;
  const { data: talks, reload: reloadTalks } = useData<Talk[]>('/talks'), mine = useMemo(() => talks?.filter(x => x.sessionId === session?.id) ?? [], [talks, session?.id]);

  useEffect(() => { began.current = Date.now(); setElapsed(0); const tick = setInterval(() => setElapsed((Date.now() - began.current) / 1000), 1000); return () => clearInterval(tick); }, [block]);
  useEffect(() => { if (block === 'keep' || block === 'listen') void reloadTalks(); scrollTo(0, 0); }, [block, reloadTalks]);
  useEffect(() => { if (!session && finished === null) go('/'); }, [session, finished]);
  if (finished !== null) return <Finished seconds={finished} />;
  if (!session || !unit) return null;

  const at = BLOCKS.indexOf(block), target = session.minutes[block] * 60, last = at === BLOCKS.length - 1, part = block === 'speak' ? DRILL_INFO[session.drill] : BLOCK_INFO[block], over = elapsed > target; // until then the work itself is the main button
  const advance = async () => {
    try {
      if (last) await save.current?.();
      const minutes = Math.min(240, (Date.now() - began.current) / 60_000);
      setSession(await api<Session>(`/sessions/${session.id}/block`, { json: { block, minutes } }));
      if (!last) return setBlock(BLOCKS[at + 1]);
      await api(`/sessions/${session.id}/finish`, { method: 'POST' });
      const spoken = (await api<Talk[]>('/talks')).filter(x => x.sessionId === session.id).reduce((n, x) => n + x.spoken, 0);
      await refresh(); // the next screen names the next session
      setFinished(spoken);
    } catch (e) { setError(e as ApiError); }
  };

  return (
    <div className="session">
      <header className="session-top">
        <Button small look="line" icon="close" aria-label={t('Leave the session')} onClick={() => { void refresh(); go('/'); }} />
        <SessionTape minutes={session.minutes} done={session.done} at={block} />
        <span className="mono session-clock" data-over={over}>{clock(elapsed)}<small> / {clock(target)}</small></span>
        <UsageMeter small />
      </header>
      <main className="session-main" key={block}>
        <p className="over" dir="auto">{unit.title}</p>
        <h1>{t(part.name)}</h1>
        <p className="lead">{t(part.how)}</p>
        {block === 'recall' && <Reviewer limit={session.short ? 8 : Math.max(8, session.minutes.recall * 5)} onDone={() => void advance()} doneLabel={t('Next: {part}', { part: t(BLOCK_INFO.listen.name) })} />}
        {block === 'listen' && topics && <ListenBlock topic={topic} title={unit.title} session={session} talks={talks ?? []} onLesson={reload} />}
        {block === 'speak' && topics && <SpeakDrill drill={session.drill} topic={topic} sessionId={session.id} short={session.short} />}
        {block === 'keep' && talks && <KeepList talks={mine} lesson={topic?.lesson ?? null} topicId={topic?.id ?? null} keeper={{ save, onCount: setKeeping }} />}
        <Problem error={error} />
      </main>
      <footer className="session-next" data-last={last}>
        <p>{over ? t('Time is up. Finish what you are doing.') : t('About {count} minutes left in this part.', { count: Math.max(1, Math.round((target - elapsed) / 60)) })}</p>
        <Button look={over || last ? 'solid' : 'tint'} icon={last ? 'check' : 'next'} onClick={() => void advance()}>{last ? (keeping ? t('Keep {count} sentences and finish', { count: keeping }) : t('Finish session')) : t('Next: {part}', { part: t(BLOCK_INFO[BLOCKS[at + 1]].name) })}</Button>
      </footer>
    </div>
  );
}

type Source = 'lesson' | 'phrases' | 'mine' | 'clip';
function ListenBlock({ topic, title, session, talks, onLesson }: { topic: Topic | null; title: string; session: Session; talks: Talk[]; onLesson: () => Promise<void> }) {
  const lesson = topic?.lesson ?? null, { data: clips } = useData<Clip[]>('/clips'), clip = clips?.find(c => c.topicId === topic?.id);
  const improved = talks.find(x => x.topicId === topic?.id && x.feedback?.improved)?.feedback?.improved, lines = useMemo(() => (improved ? sentences(improved).map(text => ({ text })) : []), [improved]);
  const phrases = useMemo(() => lesson?.phrases.map(p => ({ text: p.text, tip: p.tip })) ?? [], [lesson]);
  const preferred: Source = session.drill === 'talk' ? 'lesson' : session.drill === 'respond' && clip ? 'clip' : session.drill === '432' && lines.length ? 'mine' : 'phrases';
  const [chosen, setChosen] = useState<Source | null>(null), source = chosen ?? preferred;
  if (!lesson) return <WriteLesson topic={topic} title={title} onDone={onLesson} />;
  const options: { value: Source; label: string }[] = [{ value: 'lesson', label: t('Lesson') }, { value: 'phrases', label: t('Sentences') }, ...(lines.length ? [{ value: 'mine' as const, label: t('Your last talk') }] : []), ...(clip ? [{ value: 'clip' as const, label: t('Real speaker') }] : [])];
  return (
    <>
      <Choice label={t('What to listen to')} look="bar" value={source} onChange={setChosen} options={options} />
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
      {!again && <p>{t('There is no lesson about this yet: {title}. Your AI can write one for your level. This takes about a minute.', { title })}</p>}
      <JobPanel job={job} error={error} onRetry={() => void write()} />
      {!job && !error && <Button look={again ? 'line' : 'solid'} icon="spark" onClick={() => void write()}>{again ? t('Write this lesson again') : t('Write the lesson')}</Button>}
    </div>
  );
}

function Finished({ seconds }: { seconds: number }) {
  const { state } = useApp(), short = seconds < 60, count = short ? Math.round(seconds) : Math.round(seconds / 6) / 10, values = { count, number: number(count, Number.isInteger(count) ? 0 : 1) };
  return (
    <main className="finished">
      <h1>{t('Session done.')}</h1>
      <p className="number number-voice"><Rich parts={{ n: x => <strong>{x}</strong> }}>{short ? t('<n>{number}</n> seconds of your own voice', values) : t('<n>{number}</n> minutes of your own voice', values)}</Rich></p>
      <p>{state.next ? <>{t('Next time:')} <strong><bdi>{state.next.title}</bdi></strong> · {t(DRILL_INFO[state.next.drill].name)}</> : t('That was the last session of this plan. Plan the next topics when you are ready.')}</p>
      <div className="row"><Button icon="today" onClick={() => go('/')}>{t('Back to today')}</Button><Button look="line" onClick={() => go('/progress')}>{t('Listen to your recordings')}</Button></div>
    </main>
  );
}
