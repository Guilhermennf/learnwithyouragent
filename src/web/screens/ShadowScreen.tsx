import { useMemo, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import type { Clip, Job, Topic } from '../../shared/schema.ts';
import { sentences } from '../../shared/text.ts';
import { ClipPlayer } from '../components/ClipPlayer.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Remove } from '../components/Remove.tsx';
import { HeadphoneNote, Shadower } from '../components/Shadower.tsx';
import { Button, clock, Empty, Field, Problem, Rich } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

export function ShadowScreen() {
  const { state } = useApp(), { data: clips, error, reload } = useData<Clip[]>('/clips'), { data: topics } = useData<Topic[]>('/topics'), current = state.next?.topicId ?? topics?.[0]?.id ?? null;
  const [topicId, setTopicId] = useState<string | null>(null), chosen = topicId ?? current, [text, setText] = useState(''), [own, setOwn] = useState<string | null>(null), lines = useMemo(() => (own ? sentences(own).map(line => ({ text: line })) : []), [own]);
  return (
    <>
      <PageHead title={t('Shadowing')} lead={t('Hear a sentence and say it right after, like a shadow. Copy the pauses and the melody, not only the words.')} />
      <Problem error={error} onRetry={reload} />
      <section>
        <h2>{t('Real speakers')}</h2>
        {topics && <div className="find-for"><Field label={t('Topic')}>{id => <select id={id} value={chosen ?? ''} onChange={e => setTopicId(e.target.value)}>{topics.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select>}</Field></div>}
        {chosen && <FindClips topicId={chosen} clips={clips ?? []} onChange={reload} />}
      </section>
      <section>
        <h2>{t('Any text')}</h2>
        {own ? <><Shadower lines={lines} /><HeadphoneNote /><Button small look="plain" onClick={() => setOwn(null)}>{t('Use another text')}</Button></> : (
          <Field label={t('Paste something you want to say well')} hint={t('Your own message, a paragraph from a talk, the answer you will give tomorrow.')}>
            {id => <><textarea id={id} rows={4} maxLength={6000} dir="auto" value={text} onChange={e => setText(e.target.value)} /><Button look="line" icon="shadow" disabled={text.trim().length < 8} onClick={() => setOwn(text)}>{t('Shadow this text')}</Button></>}
          </Field>
        )}
      </section>
    </>
  );
}

export function FindClips({ topicId, clips, onChange }: { topicId: string; clips: Clip[]; onChange: () => Promise<void> | void }) {
  const { state } = useApp(), { run, job, error } = useJob<{ clips: Clip[]; queries: string[] }>(), [url, setUrl] = useState(''), [bad, setBad] = useState<ApiError | null>(null), [queries, setQueries] = useState<string[]>([]);
  const find = async () => { const r = await run(() => api<Job>('/clips/find', { json: { topicId } })); if (r) { setQueries(r.clips.length ? [] : r.queries); await onChange(); } };
  const add = async () => { try { const c = await api<Clip>('/clips', { json: { url, topicId } }); setUrl(''); setBad(null); await onChange(); go(`/shadow/${c.id}`); } catch (e) { setBad(e as ApiError); } };
  return (
    <div className="find">
      {clips.length > 0 && (
        <ul className="clips">
          {clips.map(c => (
            <li key={c.id}><a href={`#/shadow/${c.id}`}>
              <img src={`https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`} alt="" loading="lazy" width={160} height={90} />
              <span><strong dir="auto">{c.title}</strong><small>{[c.channel, c.seconds > 0 && clock(c.seconds), c.segments.length > 0 && t('with transcript')].filter(Boolean).join(' · ')}</small>{c.why && <span dir="auto">{c.why}</span>}</span>
            </a></li>
          ))}
        </ul>
      )}
      <JobPanel job={job} error={error} onRetry={() => void find()} />
      {queries.length > 0 && <p>{t('Your AI suggests these searches. Open one, then paste the link of the video you like.')} {queries.map((q, i) => <span key={q}>{i > 0 && ' · '}<a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">{q}</a></span>)}<br /><small className="hint"><Rich>{t('With <code>yt-dlp</code> installed, the app finds the videos by itself.')}</Rich></small></p>}
      <div className="row">
        {!job && !error && <Button icon="spark" onClick={() => void find()}>{t('Find videos for this topic')}</Button>}
        <form className="row" onSubmit={e => { e.preventDefault(); void add(); }}><input dir="ltr" aria-label={t('YouTube link')} placeholder={t('or paste a YouTube link')} value={url} onChange={e => { setUrl(e.target.value); setBad(null); }} /><Button type="submit" look="line" disabled={!url.trim()}>{t('Add')}</Button></form>
      </div>
      <Problem error={bad} />
    </div>
  );
}

export function ClipPage({ id }: { id: string }) {
  const { data, error, reload } = useData<Clip[]>('/clips'), clip = data?.find(c => c.id === id);
  if (!data) return <Problem error={error} onRetry={reload} />;
  if (!clip) return <Empty title={t('This clip was removed.')}><Button onClick={() => go('/shadow')}>{t('All clips')}</Button></Empty>;
  return (
    <>
      <PageHead back={['#/shadow', t('Shadowing')]} title={<span className="clip-title" dir="auto">{clip.title}</span>} lead={clip.channel} />
      <ClipPlayer clip={clip} onNamed={reload} />
      <section className="topic-foot"><Remove label={t('Remove this clip')} onConfirm={async () => { await api(`/clips/${id}`, { method: 'DELETE' }); go('/shadow'); }} /></section>
    </>
  );
}
