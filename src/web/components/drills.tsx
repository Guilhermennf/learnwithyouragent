// The six ways of speaking about a topic. Each one records you, gives feedback and lets you shadow the better version.
import { useEffect, useRef, useState } from 'react';
import { roundSeconds, talkFor } from '../../shared/drills.ts';
import { later, t } from '../../shared/i18n.ts';
import type { Drill, Feedback, Job, Roleplay, Talk, TalkTask, Topic } from '../../shared/schema.ts';
import { wordsOf } from '../../shared/text.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useData, useJob, useSaid } from '../lib/app.tsx';
import type { Take } from '../lib/recorder.ts';
import { say, stopSaying } from '../lib/say.ts';
import { FeedbackView } from './FeedbackView.tsx';
import { JobPanel } from './JobPanel.tsx';
import { RecordPanel } from './RecordPanel.tsx';
import { Recording } from './tape.tsx';
import { Button, clock, day, Field, Icon, Problem } from './ui.tsx';

type Meta = { topicId: string | null; sessionId: string | null; mode: Talk['mode']; prompt: string; round?: number };
type Common = { topic: Topic | null; sessionId: string | null; short: boolean; onSpoke?: () => void };

const addTalk = (meta: Meta, take: Pick<Take, 'seconds' | 'spoken' | 'pauses' | 'transcript'>) =>
  api<Talk>('/talks', { json: { round: 1, ...meta, prompt: meta.prompt.slice(0, 1000), seconds: take.seconds, spoken: take.spoken, pauses: take.pauses, transcript: take.transcript } });

/** The words matter more than the sound, so a talk goes on when only its recording cannot be saved. */
async function saveTake(meta: Meta, take: Take, toast: (text: string) => void): Promise<Talk> {
  const talk = await addTalk(meta, take);
  if (take.blob.size) await api(`/talks/${talk.id}/audio`, { method: 'PUT', body: take.blob, type: take.blob.type || 'audio/webm' }).catch(() => toast(t('The recording could not be saved, only its text.')));
  return talk;
}

/** Nobody should have to say something twice because the app had a problem: the same take can be sent again. */
function useKept<T>(save: (x: T) => Promise<void>) {
  const [failed, setFailed] = useState<{ x: T; error: ApiError } | null>(null);
  const keep = async (x: T) => { setFailed(null); try { await save(x); } catch (error) { setFailed({ x, error: error as ApiError }); } };
  return { keep: (x: T) => void keep(x), problem: failed && <Problem error={failed.error} onRetry={() => void keep(failed.x)} /> };
}

const facts = (talk: Talk) => [talk.wpm > 0 && t('{n} words a minute', { n: talk.wpm }), t('{count} long pauses', { count: talk.pauses })].filter(Boolean).join(' · ');

export function Task({ task }: { task: TalkTask }) {
  return <div className="task"><p className="task-prompt" dir="auto">{task.prompt}</p>{task.points.length > 0 && <ul className="cues">{task.points.map((p, i) => <li key={i} dir="auto">{p}</li>)}</ul>}</div>;
}

/** Transcript to correct, then feedback from the AI. */
export function AfterTalk({ talk, url, topicId, sessionId, compact, onFeedback }: { talk: Talk; url?: string; topicId: string | null; sessionId: string | null; compact?: boolean; onFeedback?: (f: Feedback) => void }) {
  const said = useSaid(), [text, setText] = useState(talk.transcript), [feedback, setFeedback] = useState<Feedback | null>(talk.feedback), { run, job, error } = useJob<Feedback>();
  const ask = async () => {
    const f = await run(async () => {
      if (text.trim() !== talk.transcript) await api(`/talks/${talk.id}/transcript`, { method: 'PUT', json: { transcript: text.trim() } });
      return api<Job>(`/talks/${talk.id}/feedback`, { method: 'POST' });
    });
    if (f) { setFeedback(f); onFeedback?.(f); }
  };
  const words = wordsOf(text).length, pace = talk.seconds > 3 ? Math.round(words / (talk.seconds / 60)) : 0;
  return (
    <div className="after">
      {talk.mode !== 'write' && talk.seconds > 0 && (
        <div className="after-facts">
          {url && <Recording url={url} seconds={talk.seconds} label={t('Your recording')} />}
          <p className="mono">{[t('{time} of real speech', { time: clock(talk.spoken) }), pace > 0 && t('{n} words a minute', { n: pace }), t('{count} long pauses', { count: talk.pauses })].filter(Boolean).join(' · ')}</p>
        </div>
      )}
      {feedback ? <FeedbackView feedback={feedback} topicId={topicId} sessionId={sessionId} compact={compact} /> : (
        <>
          {talk.mode !== 'write' && (
            <Field label={talk.transcript ? t('What you said') : t('Type what you said, even a short version')} hint={talk.transcript ? t('Fix only the words that were heard wrong. Leave your own mistakes in, they are what the feedback is for.') : matchMedia('(pointer: coarse)').matches ? t('The microphone key of your keyboard can write it for you.') : undefined}>
              {id => <textarea id={id} rows={5} {...said} value={text} onChange={e => setText(e.target.value)} />}
            </Field>
          )}
          <JobPanel job={job} error={error} onRetry={() => void ask()} />
          {!job && !error && <Button icon="spark" disabled={words < 3} onClick={() => void ask()}>{t('Get feedback')}</Button>}
        </>
      )}
    </div>
  );
}

/** Record, look at it, maybe record again. Used by "explain it", "react to it" and "before and after". */
function OneTalk({ task, mode, topic, sessionId, onSpoke, starters }: Common & { task: TalkTask; mode: Drill | 'free'; starters?: string[] }) {
  const [talk, setTalk] = useState<{ data: Talk; url: string } | null>(null), [round, setRound] = useState(1), [note, setNote] = useState('');
  const topicId = topic?.id ?? null, { toast } = useApp();
  const { keep, problem } = useKept(async (take: Take) => {
    if (!take.heard && !take.transcript) return setNote(t('Nothing was recorded. Check your microphone and try again.'));
    setNote('');
    setTalk({ data: await saveTake({ topicId, sessionId, mode, prompt: task.prompt, round }, take, toast), url: take.url });
    onSpoke?.();
  });
  return (
    <>
      <Task task={task} />
      {talk ? (
        <>
          <AfterTalk key={talk.data.id} talk={talk.data} url={talk.url} topicId={topicId} sessionId={sessionId} />
          <Button look="line" icon="mic" onClick={() => { setTalk(null); setRound(r => r + 1); }}>{t('Say it again')}</Button>
        </>
      ) : <>{problem || <RecordPanel seconds={task.seconds} starters={starters} onTake={keep} />}{note && <p className="problem" role="alert">{note}</p>}</>}
    </>
  );
}

export const TalkDrill = (p: Common & { mode?: Drill | 'free'; task?: TalkTask }) => <OneTalk {...p} mode={p.mode ?? 'talk'} task={p.task ?? talkFor(p.mode === 'free' || !p.mode ? 'talk' : p.mode, p.topic?.lesson ?? null, p.topic?.title ?? '')} />;

export function RespondDrill(p: Common) {
  const questions = p.topic?.lesson?.followUps ?? [], [pick, setPick] = useState(0);
  const task = pick === 0 || !questions.length ? talkFor('respond', p.topic?.lesson ?? null, p.topic?.title ?? '') : { prompt: questions[pick - 1], points: [], seconds: 75 };
  return (
    <>
      {questions.length > 0 && (
        <div className="picker" role="group" aria-label={t('What to answer')}>
          <Button small look={pick === 0 ? 'tint' : 'line'} aria-pressed={pick === 0} onClick={() => setPick(0)}>{t('React to it')}</Button>
          {questions.map((q, i) => <Button small key={i} look={pick === i + 1 ? 'tint' : 'line'} aria-pressed={pick === i + 1} title={q} onClick={() => setPick(i + 1)}>{t('Question {n}', { n: i + 1 })}</Button>)}
        </div>
      )}
      <OneTalk key={pick} {...p} mode="respond" task={task} />
    </>
  );
}

const ROUNDS = [later('Get it all out.'), later('Same message, less time.'), later('Only what matters.')];

export function RoundsDrill({ topic, sessionId, short, onSpoke }: Common) {
  const task = talkFor('432', topic?.lesson ?? null, topic?.title ?? ''), limits = roundSeconds(short), [rounds, setRounds] = useState<{ talk: Talk; url: string }[]>([]);
  const topicId = topic?.id ?? null, n = rounds.length, { toast } = useApp();
  const { keep, problem } = useKept(async (take: Take) => { const talk = await saveTake({ topicId, sessionId, mode: '432', prompt: task.prompt, round: n + 1 }, take, toast); setRounds(r => [...r, { talk, url: take.url }]); onSpoke?.(); });
  return (
    <>
      <Task task={task} />
      <ol className="rounds">
        {limits.map((s, i) => {
          const r = rounds[i];
          return (
            <li key={i} data-now={i === n}>
              <strong className="mono">{clock(s)}</strong>
              <span>{r ? facts(r.talk) : t(ROUNDS[i])}</span>
            </li>
          );
        })}
      </ol>
      {n < limits.length ? problem || <RecordPanel key={n} seconds={limits[n]} autoStop label={t('Start round {n}', { n: n + 1 })} onTake={keep} /> : <AfterTalk talk={rounds[n - 1].talk} url={rounds[n - 1].url} topicId={topicId} sessionId={sessionId} />}
    </>
  );
}

type Turn = { who: 'you' | 'partner'; text: string };
/** For a topic without a lesson. Its first line is only used by people who learn English. */
const fallbackRole = (name: string, title = name.replace(/^explain (how )?/i, '')): Roleplay => ({ scenario: t('Somebody you know wants to understand this and has a few minutes: {title}.', { title }), partner: t('Somebody curious'), opening: `Hey, do you have a minute? I keep hearing about ${title}. Can you explain it to me?`, goals: [t('Give the main point first'), t('Use one example'), t('Check that they understood')] });

export function RoleplayDrill({ topic, sessionId, onSpoke }: Common) {
  const { state } = useApp(), lang = state.profile?.target.code ?? 'en-US', said = useSaid(), role = topic?.lesson?.roleplay ?? fallbackRole(topic?.title ?? '');
  const scripted = !!topic?.lesson || (lang.startsWith('en') && state.profile?.explain === 'target'); // our own first line is in English, for people who understand it; otherwise the AI opens
  const [turns, setTurns] = useState<Turn[]>([]), [over, setOver] = useState(false), [draft, setDraft] = useState<string | null>(null), [talk, setTalk] = useState<Talk | null>(null);
  const { run, job, error } = useJob<{ say: string; done: boolean }>(), total = useRef({ seconds: 0, spoken: 0, pauses: 0 }), end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [turns.length, job]);
  useEffect(() => stopSaying, []);

  const partner = (text: string, before: Turn[]) => { setTurns([...before, { who: 'partner', text }]); void say(text, { lang, rate: state.settings.rate }); };
  const reply = async (all: Turn[]) => {
    const r = await run(() => api<Job>('/turn', { json: { roleplay: role, turns: all } }));
    if (r) { partner(r.say, all); if (r.done) setOver(true); }
  };
  const answer = (text: string) => { const all: Turn[] = [...turns, { who: 'you', text }]; setDraft(null); setTurns(all); void reply(all); };
  const take = (x: Take) => {
    total.current = { seconds: total.current.seconds + x.seconds, spoken: total.current.spoken + x.spoken, pauses: total.current.pauses + x.pauses };
    if (x.transcript) answer(x.transcript); else setDraft('');
  };
  const { keep: finish, problem } = useKept(async (_: void) => {
    stopSaying(); setOver(true);
    const lines = turns.filter(x => x.who === 'you').map(x => x.text);
    if (!lines.length) return;
    const asked = turns.filter(x => x.who === 'partner').map(x => `- ${x.text}`).join('\n');
    setTalk(await addTalk({ topicId: topic?.id ?? null, sessionId, mode: 'roleplay', prompt: `${role.partner}: ${role.scenario}\n${asked}` }, { ...total.current, transcript: lines.join('\n') }));
    onSpoke?.();
  });

  return (
    <>
      <div className="task"><p className="task-prompt" dir="auto">{role.scenario}</p><p>{t('You talk to:')} <strong><bdi>{role.partner}</bdi></strong></p><ul className="cues">{role.goals.map((g, i) => <li key={i} dir="auto">{g}</li>)}</ul></div>
      {turns.length === 0 ? <><JobPanel job={job} error={error} onRetry={() => void reply([])} />{!job && !error && <Button icon="play" onClick={() => (scripted ? partner(role.opening, []) : void reply([]))}>{t('Start the conversation')}</Button>}</> : (
        <>
          <ol className="turns">
            {turns.map((x, i) => <li key={i} data-who={x.who}><small dir="auto">{x.who === 'you' ? t('You') : role.partner}</small><p {...said}>{x.text}</p></li>)}
          </ol>
          <div ref={end} />
          {talk ? <AfterTalk talk={talk} topicId={topic?.id ?? null} sessionId={sessionId} /> : over ? problem || <Button icon="spark" onClick={() => finish()}>{t('Finish and get feedback')}</Button> : (
            <>
              <JobPanel job={job} error={error} onRetry={() => void reply(turns)} />
              {!job && !error && (draft === null
                ? <RecordPanel key={turns.length} seconds={45} label={t('Answer')} onTake={take} />
                : <Field label={t('Type what you said')}>{id => <><textarea id={id} rows={3} {...said} value={draft} autoFocus onChange={e => setDraft(e.target.value)} /><Button small disabled={!draft.trim()} onClick={() => answer(draft.trim())}>{t('Send')}</Button></>}</Field>)}
              {turns.length > 2 && !job && <Button small look="plain" onClick={() => finish()}>{t('End the conversation')}</Button>}
            </>
          )}
        </>
      )}
    </>
  );
}

/** Writing only prepares the talk: the message still has to be said, without reading it. */
export function WriteDrill({ topic, sessionId, short, onSpoke }: Common) {
  const task = talkFor('write', topic?.lesson ?? null, topic?.title ?? ''), [text, setText] = useState(''), [talk, setTalk] = useState<Talk | null>(null), [speaking, setSpeaking] = useState(false), topicId = topic?.id ?? null, said = useSaid();
  const { keep: send, problem } = useKept(async (_: void) => { setTalk(await addTalk({ topicId, sessionId, mode: 'write', prompt: task.prompt }, { seconds: 0, spoken: 0, pauses: 0, transcript: text.trim() })); });
  if (speaking) return (
    <>
      <OneTalk topic={topic} sessionId={sessionId} short={short} mode="talk" task={{ prompt: t('Now say the same message out loud. No reading.'), points: task.points, seconds: 75 }} onSpoke={onSpoke} />
      <Button small look="plain" icon="back" onClick={() => setSpeaking(false)}>{t('Look at the text again')}</Button>
    </>
  );
  return (
    <>
      <Task task={task} />
      {talk ? <><p className="written" {...said}>{talk.transcript}</p><AfterTalk talk={talk} topicId={topicId} sessionId={sessionId} onFeedback={feedback => setTalk({ ...talk, feedback })} /><Button look="voice" icon="mic" onClick={() => setSpeaking(true)}>{t('Say it out loud')}</Button></> : (
        <><Field label={t('Your message')} hint={t('Four to eight sentences, without a translator.')}>{id => <textarea id={id} rows={8} {...said} value={text} onChange={e => setText(e.target.value)} />}</Field>{problem || <Button disabled={text.trim().length < 20} onClick={() => send()}>{t('Done')}</Button>}</>
      )}
    </>
  );
}

export function HumanDrill({ topic, sessionId, onSpoke }: Common) {
  const [minutes, setMinutes] = useState(10), [saved, setSaved] = useState(false), { refresh } = useApp();
  const { keep: save, problem } = useKept(async (_: void) => { await addTalk({ topicId: topic?.id ?? null, sessionId, mode: 'human', prompt: t('A conversation with a person: {title}', { title: topic?.title ?? '' }) }, { seconds: minutes * 60, spoken: minutes * 60, pauses: 0, transcript: '' }); setSaved(true); onSpoke?.(); void refresh(); });
  return (
    <>
      <div className="task">
        <p className="task-prompt">{t('Talk about this with a real person today: {title}. In a call, with a teacher, in a language exchange or with a friend.', { title: topic?.title ?? '' })}</p>
        <ul className="cues"><li>{t('Use two sentences from this week')}</li><li>{t('Ask one question back')}</li><li>{t('Write down what you could not say')}</li></ul>
      </div>
      {saved ? <p><Icon name="check" size={18} /> {t('Saved. In Cards, “From my notes” turns what you could not say into cards.')}</p> : (
        <><Field label={t('How many minutes did you speak yourself?')} hint={t('An honest guess is fine.')}>{id => <input id={id} type="number" min={1} max={180} value={minutes} onChange={e => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 1)))} />}</Field>{problem || <Button onClick={() => save()}>{t('Save')}</Button>}</>
      )}
    </>
  );
}

export function AnchorDrill(p: Common) {
  const { data, reload } = useData<Talk[]>('/talks'), mine = data?.filter(x => x.topicId === p.topic?.id && x.hasAudio) ?? []; // newest first
  const before = mine.filter(x => x.sessionId !== p.sessionId && (x.mode === 'talk' || x.mode === 'anchor')).at(-1), now = mine.find(x => x.sessionId === p.sessionId && x.mode === 'anchor');
  return (
    <>
      <OneTalk {...p} mode="anchor" task={talkFor('anchor', p.topic?.lesson ?? null, p.topic?.title ?? '')} onSpoke={() => { p.onSpoke?.(); void reload(); }} />
      {before && (
        <div className="versus">
          <h3>{t('Before and after')}</h3>
          {[{ talk: before, label: day(before.createdAt) }, ...(now ? [{ talk: now, label: t('Today') }] : [])].map(({ talk, label }) => (
            <div key={talk.id}><strong>{label}</strong><Recording url={`/api/talks/${talk.id}/audio`} seconds={talk.seconds} label={label} /><p className="mono">{facts(talk)}</p></div>
          ))}
          {!now && <p className="hint">{t('Record first, then listen to both.')}</p>}
        </div>
      )}
    </>
  );
}

export function SpeakDrill({ drill, ...p }: Common & { drill: Drill }) {
  switch (drill) {
    case 'respond': return <RespondDrill {...p} />;
    case 'roleplay': return <RoleplayDrill {...p} />;
    case '432': return <RoundsDrill {...p} />;
    case 'write': return <WriteDrill {...p} />;
    case 'human': return <HumanDrill {...p} />;
    case 'anchor': return <AnchorDrill {...p} />;
    default: return <TalkDrill {...p} />;
  }
}
