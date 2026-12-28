import { useState } from 'react';
import { later, t } from '../../shared/i18n.ts';
import type { Clip, Job, Look, Talk, Topic } from '../../shared/schema.ts';
import { SERVICES } from '../../shared/services.ts';
import { makeGap } from '../../shared/text.ts';
import type { SetupInfo } from '../components/AgentPicker.tsx';
import { AfterTalk, RoleplayDrill, TalkDrill } from '../components/drills.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { KeepList } from '../components/KeepList.tsx';
import { LessonPlayer, LOOK_NAMES } from '../components/LessonPlayer.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Gapped } from '../components/Reviewer.tsx';
import { Shadower } from '../components/Shadower.tsx';
import { Recording } from '../components/tape.tsx';
import { Button, day, Empty, Field, Icon, Problem, Sheet } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';
import { WriteLesson } from './SessionScreen.tsx';
import { FindClips } from './ShadowScreen.tsx';

const AUTHORS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', chatgpt: 'ChatGPT', openrouter: 'OpenRouter', ...Object.fromEntries(SERVICES.map(s => [s.id, s.label])) };
/** Groups come from a lesson pack in its own language. Only the names that the app gives itself are translated. */
const groupOf = (topic: Topic) => topic.group || later('Topics');

export function Topics() {
  const { data, error, reload } = useData<Topic[]>('/topics'), [adding, setAdding] = useState(false), { state } = useApp();
  const groups = [...new Set(data?.map(groupOf))], planned = new Set(state.plan?.units.map(u => u.topicId));
  return (
    <>
      <PageHead title={t('Topics')} lead={t('Every topic has a short lesson to watch, sentences to shadow and a conversation to practise.')}><Button icon="plus" onClick={() => setAdding(true)}>{t('Add a topic')}</Button></PageHead>
      <Problem error={error} onRetry={reload} />
      {groups.map(g => (
        <section key={g}>
          <h2 dir="auto">{t(g)}</h2>
          <ul className="topic-list">
            {data!.filter(x => groupOf(x) === g).map(x => (
              <li key={x.id}><a href={`#/topics/${encodeURIComponent(x.id)}`}><span><strong dir="auto">{x.title}</strong><em dir="auto">{x.outcome}</em><small>{[planned.has(x.id) && t('In your plan'), !x.lesson && t('No lesson yet'), x.lessonBy && x.lessonBy !== 'pack' && t('Lesson by {name}', { name: AUTHORS[x.lessonBy] ?? t('your AI') })].filter(Boolean).join(' · ')}</small></span><Icon name="chevron" size={18} /></a></li>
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
  const save = async () => { try { const { id } = await api<Topic>('/topics', { json: { title, notes } }); onClose(); go(`/topics/${id}`); } catch (e) { setError(e as ApiError); } };
  return (
    <Sheet title={t('Add a topic')} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <Field label={t('Topic')}>{id => <input id={id} value={title} maxLength={120} placeholder={t('For example: how our payment system works')} onChange={e => setTitle(e.target.value)} required />}</Field>
        <Field label={t('Notes for your AI (optional)')} hint={t('Paste a job description, your own notes or an article. The lesson is written from it.')}>{id => <textarea id={id} rows={6} maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)} />}</Field>
        <Problem error={error} />
        <Button type="submit" disabled={title.trim().length < 2}>{t('Add')}</Button>
      </form>
    </Sheet>
  );
}

const TABS = [['watch', later('Watch')], ['shadow', later('Shadowing')], ['talk', later('Explain it')], ['roleplay', later('Roleplay')], ['keep', later('Keep')]] as const;

export function TopicPage({ id }: { id: string }) {
  const { state } = useApp(), { data: topics, error, reload } = useData<Topic[]>('/topics'), { data: talks } = useData<Talk[]>('/talks'), { data: clips, reload: reloadClips } = useData<Clip[]>('/clips');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('watch'), topic = topics?.find(x => x.id === id), lesson = topic?.lesson ?? null, mine = talks?.filter(x => x.topicId === id) ?? [];
  if (!topics) return <Problem error={error} onRetry={reload} />;
  if (!topic) return <Empty title={t('This topic does not exist any more.')}><Button onClick={() => go('/topics')}>{t('All topics')}</Button></Empty>;
  return (
    <>
      <PageHead back={['#/topics', t('Topics')]} title={<span dir="auto">{topic.title}</span>} lead={<span dir="auto">{topic.outcome || lesson?.outcome}</span>} />
      {!lesson ? <WriteLesson topic={topic} title={topic.title} onDone={reload} /> : (
        <>
          <div className="tabs" role="tablist" aria-label={t('Practice')}>{TABS.map(([k, label]) => <button type="button" role="tab" key={k} aria-selected={tab === k} onClick={() => setTab(k)}>{t(label)}</button>)}</div>
          <div className="topic-body">
            {tab === 'watch' && <><LessonPlayer lesson={lesson} />{state.on === 'computer' && state.profile?.target.code.startsWith('en') && <VideoExport key={state.settings.look} topic={topic} look={state.settings.look} />}</>}
            {tab === 'shadow' && <>
              <Shadower lines={lesson.phrases.map(p => ({ text: p.text, tip: p.tip }))} topicId={id} />
              <section><h2>{t('Real speakers')}</h2><FindClips topicId={id} clips={clips?.filter(c => c.topicId === id) ?? []} onChange={reloadClips} /></section>
            </>}
            {tab === 'talk' && <TalkDrill topic={topic} sessionId={null} short={false} mode="free" />}
            {tab === 'roleplay' && <RoleplayDrill topic={topic} sessionId={null} short={false} />}
            {tab === 'keep' && <><ul className="group phrases">{lesson.phrases.map(p => <li key={p.text}><p className="hint" dir="auto">{p.situation}</p><Gapped text={makeGap(p.text, p.gap)} /></li>)}</ul><h2>{t('Add to your cards')}</h2><KeepList talks={mine} lesson={lesson} topicId={id} /></>}
          </div>
        </>
      )}
      {mine.length > 0 && <section><h2>{t('Your recordings')}</h2><TalkList talks={mine} /></section>}
      <section className="topic-foot">
        {lesson && <WriteLesson topic={topic} title={topic.title} onDone={reload} again />}
        {topic.source !== 'pack' && <Remove label={t('Remove this topic')} onConfirm={async () => { await api(`/topics/${id}`, { method: 'DELETE' }); go('/topics'); }} />}
      </section>
    </>
  );
}

export function Remove({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> | void }) {
  const [sure, setSure] = useState(false);
  return sure ? <div className="row"><Button small look="ink" onClick={() => void onConfirm()}>{t('Yes, remove it')}</Button><Button small look="plain" onClick={() => setSure(false)}>{t('Keep it')}</Button></div> : <Button small look="plain" icon="trash" onClick={() => setSure(true)}>{label}</Button>;
}

function VideoExport({ topic, look }: { topic: Topic; look: Look }) {
  const { data: setup } = useData<SetupInfo>('/setup'), { run, job, error } = useJob<{ version: number }>(), [version, setVersion] = useState(0);
  const { data: ready } = useData<{ version: number } | null>(`/topics/${encodeURIComponent(topic.id)}/video/info?look=${look}`), shown = version || ready?.version;
  const make = async () => { const r = await run(() => api<Job>(`/topics/${encodeURIComponent(topic.id)}/video?look=${look}`, { method: 'POST' })); if (r) setVersion(r.version); };
  const url = `/api/topics/${encodeURIComponent(topic.id)}/video?look=${look}&v=${shown}`;
  return (
    <section className="export">
      <h2>{t('Take it with you')}</h2>
      {shown ? <><video src={url} controls preload="metadata" /><a className="btn btn-line" href={url} download={`${topic.title}${look === 'text' ? '' : ` (${t(LOOK_NAMES[look])})`}.mp4`}>{t('Save the video')}</a></> : <p>{t('Turn this lesson into a video for your phone, your notes or YouTube. It gets the style you chose for the player: {style}.', { style: t(LOOK_NAMES[look]) })}</p>}
      <JobPanel job={job} error={error} onRetry={() => void make()} />
      {setup?.video && !setup.video.ready && !shown && <p className="hint">{t('To make videos, install: {programs}.', { programs: setup.video.missing.join(', ') })}</p>}
      {!job && !error && setup?.video?.ready && <Button look="line" icon="film" onClick={() => void make()}>{shown ? t('Make it again') : t('Make the video')}</Button>}
    </section>
  );
}

export function TalkList({ talks, onChange }: { talks: Talk[]; onChange?: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="group talks">
      {talks.map(x => (
        <li key={x.id}>
          <div className="talk-row">
            <span><strong>{day(x.createdAt)}</strong> <bdi>{x.prompt.split('\n')[0]}</bdi></span>
            {x.hasAudio && <Recording url={`/api/talks/${x.id}/audio`} seconds={x.seconds} label={t('Recording from {date}', { date: day(x.createdAt) })} />}
            {(x.transcript || x.feedback) && <Button small look="plain" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? t('Close') : x.feedback ? t('Feedback') : t('Details')}</Button>}
          </div>
          {open === x.id && <div className="talk-open"><AfterTalk talk={x} topicId={x.topicId} sessionId={null} />{onChange && <Remove label={t('Delete this recording')} onConfirm={async () => { await api(`/talks/${x.id}`, { method: 'DELETE' }); onChange(); }} />}</div>}
        </li>
      ))}
    </ul>
  );
}
