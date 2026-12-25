// The six ways of speaking about a topic. Each one records you, gives feedback and lets you shadow the better version.
import { useEffect, useRef, useState } from 'react';
import { roundSeconds, talkFor } from '../../shared/drills.ts';
import type { Drill, Feedback, Job, Roleplay, Talk, TalkTask, Topic } from '../../shared/schema.ts';
import { api } from '../lib/api.ts';
import { useApp, useData, useJob } from '../lib/app.tsx';
import type { Take } from '../lib/recorder.ts';
import { say, stopSaying } from '../lib/say.ts';
import { FeedbackView } from './FeedbackView.tsx';
import { JobPanel } from './JobPanel.tsx';
import { RecordPanel } from './RecordPanel.tsx';
import { Recording } from './tape.tsx';
import { Button, clock, day, Field, Icon, plural } from './ui.tsx';

type Meta = { topicId: string | null; sessionId: string | null; mode: Talk['mode']; prompt: string; round?: number };
type Common = { topic: Topic | null; sessionId: string | null; short: boolean; onSpoke?: () => void };

const addTalk = (meta: Meta, take: Pick<Take, 'seconds' | 'spoken' | 'pauses' | 'transcript'>) =>
  api<Talk>('/talks', { json: { round: 1, ...meta, prompt: meta.prompt.slice(0, 1000), seconds: take.seconds, spoken: take.spoken, pauses: take.pauses, transcript: take.transcript } });

async function saveTake(meta: Meta, take: Take): Promise<Talk> {
  const talk = await addTalk(meta, take);
  if (take.blob.size) await api(`/talks/${talk.id}/audio`, { method: 'PUT', body: take.blob, type: take.blob.type || 'audio/webm' });
  return talk;
}

export function Task({ task }: { task: TalkTask }) {
  return <div className="task"><p className="task-prompt">{task.prompt}</p>{task.points.length > 0 && <ul className="cues">{task.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}</div>;
}

/** Transcript to correct, then feedback from the agent. */
export function AfterTalk({ talk, url, topicId, sessionId, compact, onFeedback }: { talk: Talk; url?: string; topicId: string | null; sessionId: string | null; compact?: boolean; onFeedback?: (f: Feedback) => void }) {
  const [text, setText] = useState(talk.transcript), [feedback, setFeedback] = useState<Feedback | null>(talk.feedback), { run, job, error } = useJob<Feedback>();
  const ask = async () => {
    if (text.trim() !== talk.transcript) await api(`/talks/${talk.id}/transcript`, { method: 'PUT', json: { transcript: text.trim() } });
    const f = await run(() => api<Job>(`/talks/${talk.id}/feedback`, { method: 'POST' }));
    if (f) { setFeedback(f); onFeedback?.(f); }
  };
  const words = text.trim().split(/\s+/).filter(Boolean).length, pace = talk.seconds > 3 ? Math.round(words / (talk.seconds / 60)) : 0;
  return (
    <div className="after">
      {talk.mode !== 'write' && talk.seconds > 0 && (
        <div className="after-facts">
          {url && <Recording url={url} seconds={talk.seconds} label="your recording" />}
          <p className="mono">{clock(talk.spoken)} of real speech{pace > 0 && `, ${pace} words a minute`}, {plural(talk.pauses, 'long pause')}</p>
        </div>
      )}
      {feedback ? <FeedbackView feedback={feedback} topicId={topicId} sessionId={sessionId} compact={compact} /> : (
        <>
          {talk.mode !== 'write' && (
            <Field label={talk.transcript ? 'What you said' : 'Type what you said, even a short version'} hint={talk.transcript ? 'Fix only the words that were heard wrong. Leave your own mistakes in, they are what the feedback is for.' : matchMedia('(pointer: coarse)').matches ? 'The microphone key of your keyboard can write it for you.' : undefined}>
              {id => <textarea id={id} rows={5} value={text} onChange={e => setText(e.target.value)} />}
            </Field>
          )}
          <JobPanel job={job} error={error} onRetry={() => void ask()} />
          {!job && !error && <Button icon="spark" disabled={words < 3} onClick={() => void ask()}>Get feedback</Button>}
        </>
      )}
    </div>
  );
}

/** Record, look at it, maybe record again. Used by "explain it", "react to it" and "before and after". */
function OneTalk({ task, mode, topic, sessionId, onSpoke, starters }: Common & { task: TalkTask; mode: Drill | 'free'; starters?: string[] }) {
  const [talk, setTalk] = useState<{ data: Talk; url: string } | null>(null), [round, setRound] = useState(1), [note, setNote] = useState('');
  const topicId = topic?.id ?? null;
  const save = async (take: Take) => {
    if (!take.heard && !take.transcript) return setNote('Nothing was recorded. Check your microphone and try again.');
    setNote('');
    setTalk({ data: await saveTake({ topicId, sessionId, mode, prompt: task.prompt, round }, take), url: take.url });
    onSpoke?.();
  };
  return (
    <>
      <Task task={task} />
      {talk ? (
        <>
          <AfterTalk key={talk.data.id} talk={talk.data} url={talk.url} topicId={topicId} sessionId={sessionId} />
          <Button look="line" icon="mic" onClick={() => { setTalk(null); setRound(r => r + 1); }}>Say it again</Button>
        </>
      ) : <><RecordPanel seconds={task.seconds} starters={starters} onTake={t => void save(t)} />{note && <p className="problem" role="alert">{note}</p>}</>}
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
        <div className="picker" role="group" aria-label="What to answer">
          <Button small look={pick === 0 ? 'tint' : 'line'} aria-pressed={pick === 0} onClick={() => setPick(0)}>React</Button>
          {questions.map((q, i) => <Button small key={i} look={pick === i + 1 ? 'tint' : 'line'} aria-pressed={pick === i + 1} title={q} onClick={() => setPick(i + 1)}>Question {i + 1}</Button>)}
        </div>
      )}
      <OneTalk key={pick} {...p} mode="respond" task={task} />
    </>
  );
}

export function RoundsDrill({ topic, sessionId, short, onSpoke }: Common) {
  const task = talkFor('432', topic?.lesson ?? null, topic?.title ?? ''), limits = roundSeconds(short), [rounds, setRounds] = useState<{ talk: Talk; url: string }[]>([]);
  const topicId = topic?.id ?? null, n = rounds.length;
  const save = async (take: Take) => { const talk = await saveTake({ topicId, sessionId, mode: '432', prompt: task.prompt, round: n + 1 }, take); setRounds(r => [...r, { talk, url: take.url }]); onSpoke?.(); };
  return (
    <>
      <Task task={task} />
      <ol className="rounds">
        {limits.map((s, i) => {
          const r = rounds[i];
          return (
            <li key={i} data-now={i === n}>
              <strong className="mono">{clock(s)}</strong>
              {r ? <span>{r.talk.wpm > 0 && `${r.talk.wpm} words a minute, `}{plural(r.talk.pauses, 'long pause')}</span> : <span>{['Get it all out.', 'Same message, less time.', 'Only what matters.'][i]}</span>}
            </li>
          );
        })}
      </ol>
      {n < limits.length ? <RecordPanel key={n} seconds={limits[n]} autoStop label={`Start round ${n + 1}`} onTake={t => void save(t)} /> : <AfterTalk talk={rounds[n - 1].talk} url={rounds[n - 1].url} topicId={topicId} sessionId={sessionId} />}
    </>
  );
}

type Turn = { who: 'you' | 'partner'; text: string };
const fallbackRole = (name: string, title = name.replace(/^explain (how )?/i, '')): Roleplay => ({ scenario: `A colleague wants to understand "${title}" and has a few minutes.`, partner: 'A curious colleague', opening: `Hey, do you have a minute? I keep hearing about ${title}. Can you explain it to me?`, goals: ['Give the main point first', 'Use one example', 'Check that they understood'] });

export function RoleplayDrill({ topic, sessionId, onSpoke }: Common) {
  const { state } = useApp(), lang = state.profile?.target.code ?? 'en-US', role = topic?.lesson?.roleplay ?? fallbackRole(topic?.title ?? 'this topic');
  const scripted = !!topic?.lesson || lang.startsWith('en'); // our own first line is in English, so in other languages the agent opens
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
  const take = (t: Take) => {
    total.current = { seconds: total.current.seconds + t.seconds, spoken: total.current.spoken + t.spoken, pauses: total.current.pauses + t.pauses };
    if (t.transcript) answer(t.transcript); else setDraft('');
  };
  const finish = async () => {
    stopSaying(); setOver(true);
    const lines = turns.filter(t => t.who === 'you').map(t => t.text);
    if (!lines.length) return;
    const asked = turns.filter(t => t.who === 'partner').map(t => `- ${t.text}`).join('\n');
    setTalk(await addTalk({ topicId: topic?.id ?? null, sessionId, mode: 'roleplay', prompt: `Roleplay with ${role.partner}. ${role.scenario}\nThey said:\n${asked}` }, { ...total.current, transcript: lines.join('\n') }));
    onSpoke?.();
  };

  return (
    <>
      <div className="task"><p className="task-prompt">{role.scenario}</p><p>You are talking to <strong>{role.partner}</strong>. Try to:</p><ul className="cues">{role.goals.map((g, i) => <li key={i}>{g}</li>)}</ul></div>
      {turns.length === 0 ? <><JobPanel job={job} error={error} onRetry={() => void reply([])} />{!job && !error && <Button icon="play" onClick={() => (scripted ? partner(role.opening, []) : void reply([]))}>Start the conversation</Button>}</> : (
        <>
          <ol className="turns">
            {turns.map((t, i) => <li key={i} data-who={t.who}><small>{t.who === 'you' ? 'You' : role.partner}</small><p>{t.text}</p></li>)}
          </ol>
          <div ref={end} />
          {talk ? <AfterTalk talk={talk} topicId={topic?.id ?? null} sessionId={sessionId} /> : over ? <Button icon="spark" onClick={() => void finish()}>Finish and get feedback</Button> : (
            <>
              <JobPanel job={job} error={error} onRetry={() => void reply(turns)} />
              {!job && !error && (draft === null
                ? <RecordPanel key={turns.length} seconds={45} label="Answer" onTake={take} />
                : <Field label="Type what you said">{id => <><textarea id={id} rows={3} value={draft} autoFocus onChange={e => setDraft(e.target.value)} /><Button small disabled={!draft.trim()} onClick={() => answer(draft.trim())}>Send</Button></>}</Field>)}
              {turns.length > 2 && !job && <Button small look="plain" onClick={() => void finish()}>End the conversation</Button>}
            </>
          )}
        </>
      )}
    </>
  );
}

/** Writing only prepares the talk: the message still has to be said, without reading it. */
export function WriteDrill({ topic, sessionId, short, onSpoke }: Common) {
  const task = talkFor('write', topic?.lesson ?? null, topic?.title ?? ''), [text, setText] = useState(''), [talk, setTalk] = useState<Talk | null>(null), [speaking, setSpeaking] = useState(false), topicId = topic?.id ?? null;
  const send = async () => { setTalk(await addTalk({ topicId, sessionId, mode: 'write', prompt: task.prompt }, { seconds: 0, spoken: 0, pauses: 0, transcript: text.trim() })); };
  if (speaking) return (
    <>
      <OneTalk topic={topic} sessionId={sessionId} short={short} mode="talk" task={{ prompt: 'Now say the same message to your team. No reading.', points: task.points, seconds: 75 }} onSpoke={onSpoke} />
      <Button small look="plain" icon="back" onClick={() => setSpeaking(false)}>Look at the text again</Button>
    </>
  );
  return (
    <>
      <Task task={task} />
      {talk ? <><p className="written">{talk.transcript}</p><AfterTalk talk={talk} topicId={topicId} sessionId={sessionId} onFeedback={feedback => setTalk({ ...talk, feedback })} /><Button look="voice" icon="mic" onClick={() => setSpeaking(true)}>Say it out loud</Button></> : (
        <><Field label="Your message" hint="Four to eight sentences. No translator, no autocomplete.">{id => <textarea id={id} rows={8} value={text} onChange={e => setText(e.target.value)} />}</Field><Button disabled={text.trim().length < 20} onClick={() => void send()}>Done writing</Button></>
      )}
    </>
  );
}

export function HumanDrill({ topic, sessionId, onSpoke }: Common) {
  const [minutes, setMinutes] = useState(10), [saved, setSaved] = useState(false), { refresh } = useApp();
  const save = async () => { await addTalk({ topicId: topic?.id ?? null, sessionId, mode: 'human', prompt: `Conversation about ${topic?.title ?? 'anything'}` }, { seconds: minutes * 60, spoken: minutes * 60, pauses: 0, transcript: '' }); setSaved(true); onSpoke?.(); void refresh(); };
  return (
    <>
      <div className="task">
        <p className="task-prompt">Practise "{topic?.title}" in a real conversation today: a call, a teacher, a language exchange, a friend from work.</p>
        <ul className="cues"><li>Use two sentences from this week</li><li>Ask one question back</li><li>Write down what you could not say</li></ul>
      </div>
      {saved ? <p><Icon name="check" size={18} /> Logged. Turn the sentences you could not say into cards in the next step.</p> : (
        <><Field label="How many minutes did you speak yourself?" hint="An honest guess is fine.">{id => <input id={id} type="number" min={1} max={180} value={minutes} onChange={e => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 1)))} />}</Field><Button onClick={() => void save()}>Log this conversation</Button></>
      )}
    </>
  );
}

export function AnchorDrill(p: Common) {
  const { data, reload } = useData<Talk[]>('/talks'), mine = data?.filter(t => t.topicId === p.topic?.id && t.hasAudio) ?? []; // newest first
  const before = mine.filter(t => t.sessionId !== p.sessionId && (t.mode === 'talk' || t.mode === 'anchor')).at(-1), now = mine.find(t => t.sessionId === p.sessionId && t.mode === 'anchor');
  return (
    <>
      <OneTalk {...p} mode="anchor" task={talkFor('anchor', p.topic?.lesson ?? null, p.topic?.title ?? '')} onSpoke={() => { p.onSpoke?.(); void reload(); }} />
      {before && (
        <div className="versus">
          <h3>Before and after</h3>
          {[{ t: before, label: `First time, ${day(before.createdAt)}` }, ...(now ? [{ t: now, label: 'Today' }] : [])].map(({ t, label }) => (
            <div key={t.id}><strong>{label}</strong><Recording url={`/api/talks/${t.id}/audio`} seconds={t.seconds} label={label} /><p className="mono">{t.wpm} words a minute, {plural(t.pauses, 'long pause')}</p></div>
          ))}
          {!now && <p className="hint">Record first, then listen to both.</p>}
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
