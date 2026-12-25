import { useState } from 'react';
import type { Clip, Job, Look, Talk, Topic } from '../../shared/schema.ts';
import { makeGap } from '../../shared/text.ts';
import type { SetupInfo } from '../components/AgentPicker.tsx';
import { AfterTalk, RoleplayDrill, TalkDrill } from '../components/drills.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { KeepList } from '../components/KeepList.tsx';
import { LessonPlayer, LOOK_NAMES } from '../components/LessonPlayer.tsx';
import { Gapped } from '../components/Reviewer.tsx';
import { Shadower } from '../components/Shadower.tsx';
import { Recording } from '../components/tape.tsx';
import { Button, day, Empty, Field, Problem, Sheet } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';
import { WriteLesson } from './SessionScreen.tsx';
import { FindClips } from './ShadowScreen.tsx';

const AUTHOR: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', manual: 'your chatbot' };

export function Topics() {
  const { data, error, reload } = useData<Topic[]>('/topics'), [adding, setAdding] = useState(false), { state } = useApp();
  const groups = [...new Set(data?.map(t => t.group || 'Topics'))], planned = new Set(state.plan?.units.map(u => u.topicId));
  return (
    <>
      <header className="page-head"><div><h1>Topics</h1><p className="lead">Every topic has a short lesson to watch, sentences to shadow and a conversation to practise.</p></div><Button icon="plus" onClick={() => setAdding(true)}>Add a topic</Button></header>
      <Problem error={error} onRetry={reload} />
      {groups.map(g => (
        <section key={g} className="group">
          <h2>{g}</h2>
          <ul className="topic-list">
            {data!.filter(t => (t.group || 'Topics') === g).map(t => (
              <li key={t.id}><a href={`#/topics/${encodeURIComponent(t.id)}`}><strong>{t.title}</strong><span>{t.outcome}</span><small>{[planned.has(t.id) && 'In your plan', !t.lesson && 'No lesson yet', t.lessonBy && t.lessonBy !== 'pack' && `Lesson by ${AUTHOR[t.lessonBy] ?? 'your agent'}`].filter(Boolean).join(' · ')}</small></a></li>
            ))}
          </ul>
        </section>
      ))}
      {adding && <NewTopic onClose={() => setAdding(false)} />}
    </>
  );
}

function NewTopic({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState(''), [notes, setNotes] = useState(''), [error, setError] = useState<ApiError | null>(null);
  const save = async () => { try { const t = await api<Topic>('/topics', { json: { title, notes } }); onClose(); go(`/topics/${t.id}`); } catch (e) { setError(e as ApiError); } };
  return (
    <Sheet title="Add a topic" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <Field label="Topic">{id => <input id={id} value={title} maxLength={120} placeholder="Event-driven architecture" onChange={e => setTitle(e.target.value)} required />}</Field>
        <Field label="Notes for your agent (optional)" hint="Paste a job description, your own notes or an article. The lesson is written from it.">{id => <textarea id={id} rows={6} maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)} />}</Field>
        <Problem error={error} />
        <Button type="submit" disabled={title.trim().length < 2}>Add topic</Button>
      </form>
    </Sheet>
  );
}

const TABS = [['watch', 'Watch'], ['shadow', 'Shadow'], ['talk', 'Explain it'], ['roleplay', 'Roleplay'], ['keep', 'Keep']] as const;

export function TopicPage({ id }: { id: string }) {
  const { state } = useApp(), { data: topics, error, reload } = useData<Topic[]>('/topics'), { data: talks } = useData<Talk[]>('/talks'), { data: clips, reload: reloadClips } = useData<Clip[]>('/clips');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('watch'), topic = topics?.find(t => t.id === id), lesson = topic?.lesson ?? null, mine = talks?.filter(t => t.topicId === id) ?? [];
  if (!topics) return <Problem error={error} onRetry={reload} />;
  if (!topic) return <Empty title="This topic does not exist any more."><Button onClick={() => go('/topics')}>All topics</Button></Empty>;
  return (
    <>
      <header className="page-head"><div><a className="crumb" href="#/topics">Topics</a><h1>{topic.title}</h1><p className="lead">{topic.outcome || lesson?.outcome}</p></div></header>
      {!lesson ? <WriteLesson topic={topic} title={topic.title} onDone={reload} /> : (
        <>
          <div className="tabs" role="tablist" aria-label="Practice">{TABS.map(([k, label]) => <button type="button" role="tab" key={k} aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div>
          <div className="topic-body">
            {tab === 'watch' && <><LessonPlayer lesson={lesson} />{state.profile?.target.code.startsWith('en') && <VideoExport key={state.settings.look} topic={topic} look={state.settings.look} />}</>}
            {tab === 'shadow' && <>
              <Shadower lines={lesson.phrases.map(p => ({ text: p.text, tip: p.tip }))} topicId={id} />
              <section><h2>Real speakers</h2><FindClips topicId={id} clips={clips?.filter(c => c.topicId === id) ?? []} onChange={reloadClips} /></section>
            </>}
            {tab === 'talk' && <TalkDrill topic={topic} sessionId={null} short={false} mode="free" />}
            {tab === 'roleplay' && <RoleplayDrill topic={topic} sessionId={null} short={false} />}
            {tab === 'keep' && <><ul className="phrases">{lesson.phrases.map(p => <li key={p.text}><p className="hint">{p.situation}</p><Gapped text={makeGap(p.text, p.gap)} /></li>)}</ul><h2>Add to your cards</h2><KeepList talks={mine} lesson={lesson} topicId={id} /></>}
          </div>
        </>
      )}
      {mine.length > 0 && <section><h2>Your recordings</h2><TalkList talks={mine} /></section>}
      <section className="topic-foot">
        {lesson && <WriteLesson topic={topic} title={topic.title} onDone={reload} again />}
        {topic.source !== 'pack' && <Remove label="Remove this topic" onConfirm={async () => { await api(`/topics/${id}`, { method: 'DELETE' }); go('/topics'); }} />}
      </section>
    </>
  );
}

export function Remove({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> | void }) {
  const [sure, setSure] = useState(false);
  return sure ? <div className="row"><Button small look="voice" onClick={() => void onConfirm()}>Yes, remove it</Button><Button small look="plain" onClick={() => setSure(false)}>Keep it</Button></div> : <Button small look="plain" icon="trash" onClick={() => setSure(true)}>{label}</Button>;
}

function VideoExport({ topic, look }: { topic: Topic; look: Look }) {
  const { data: setup } = useData<SetupInfo>('/setup'), { run, job, error } = useJob<{ version: number }>(), [version, setVersion] = useState(0);
  const { data: ready } = useData<{ version: number } | null>(`/topics/${encodeURIComponent(topic.id)}/video/info?look=${look}`), shown = version || ready?.version;
  const make = async () => { const r = await run(() => api<Job>(`/topics/${encodeURIComponent(topic.id)}/video?look=${look}`, { method: 'POST' })); if (r) setVersion(r.version); };
  const url = `/api/topics/${encodeURIComponent(topic.id)}/video?look=${look}&v=${shown}`;
  return (
    <section className="export">
      <h2>Take it with you</h2>
      {shown ? <><video src={url} controls preload="metadata" /><a className="btn btn-line" href={url} download={`${topic.title}${look === 'text' ? '' : ` (${LOOK_NAMES[look]})`}.mp4`}>Save the MP4</a></> : <p>Turn this lesson into an MP4 for your phone, your notes or YouTube. It gets the style you chose for the player: {LOOK_NAMES[look]}.</p>}
      <JobPanel job={job} error={error} onRetry={() => void make()} />
      {setup && !setup.video.ready && !shown && <p className="hint">To make videos, install {setup.video.missing.join(' and ')}.</p>}
      {!job && !error && setup?.video.ready && <Button look="line" icon="film" onClick={() => void make()}>{shown ? 'Make it again' : 'Make the video'}</Button>}
    </section>
  );
}

export function TalkList({ talks, onChange }: { talks: Talk[]; onChange?: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="talks">
      {talks.map(t => (
        <li key={t.id}>
          <div className="talk-row">
            <span><strong>{day(t.createdAt)}</strong> {t.prompt.split('\n')[0]}</span>
            {t.hasAudio && <Recording url={`/api/talks/${t.id}/audio`} seconds={t.seconds} label={`recording from ${day(t.createdAt)}`} />}
            {(t.transcript || t.feedback) && <Button small look="plain" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Close' : t.feedback ? 'Feedback' : 'Details'}</Button>}
          </div>
          {open === t.id && <div className="talk-open"><AfterTalk talk={t} topicId={t.topicId} sessionId={null} />{onChange && <Remove label="Delete this recording" onConfirm={async () => { await api(`/talks/${t.id}`, { method: 'DELETE' }); onChange(); }} />}</div>}
        </li>
      ))}
    </ul>
  );
}
