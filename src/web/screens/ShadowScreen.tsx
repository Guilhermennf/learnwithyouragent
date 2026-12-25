import { useMemo, useState } from 'react';
import type { Clip, Job, Topic } from '../../shared/schema.ts';
import { sentences } from '../../shared/text.ts';
import { ClipPlayer } from '../components/ClipPlayer.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { HeadphoneNote, Shadower } from '../components/Shadower.tsx';
import { Button, clock, Empty, Field, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';
import { Remove } from './Topics.tsx';

export function ShadowScreen() {
  const { state } = useApp(), { data: clips, error, reload } = useData<Clip[]>('/clips'), { data: topics } = useData<Topic[]>('/topics'), current = state.next?.topicId ?? topics?.[0]?.id ?? null;
  const [topicId, setTopicId] = useState<string | null>(null), chosen = topicId ?? current, [text, setText] = useState(''), [own, setOwn] = useState<string | null>(null), lines = useMemo(() => (own ? sentences(own).map(t => ({ text: t })) : []), [own]);
  return (
    <>
      <header className="page-head"><div><h1>Shadow</h1><p className="lead">Pick one short clip and stay with it for three or four days. Copy the pauses and the stress, not only the words.</p></div></header>
      <Problem error={error} onRetry={reload} />
      <section>
        <h2>Real speakers</h2>
        {topics && <div className="find-for"><Field label="Topic">{id => <select id={id} value={chosen ?? ''} onChange={e => setTopicId(e.target.value)}>{topics.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}</Field></div>}
        {chosen && <FindClips topicId={chosen} clips={clips ?? []} onChange={reload} />}
      </section>
      <section>
        <h2>Any text</h2>
        {own ? <><Shadower lines={lines} /><HeadphoneNote /><Button small look="plain" onClick={() => setOwn(null)}>Use another text</Button></> : (
          <Field label="Paste something you want to say well" hint="Your own message, a paragraph from a talk, the answer you will give tomorrow.">
            {id => <><textarea id={id} rows={4} maxLength={6000} value={text} onChange={e => setText(e.target.value)} /><Button look="line" icon="shadow" disabled={text.trim().length < 8} onClick={() => setOwn(text)}>Shadow this text</Button></>}
          </Field>
        )}
      </section>
    </>
  );
}

export function FindClips({ topicId, clips, onChange }: { topicId: string; clips: Clip[]; onChange: () => Promise<void> | void }) {
  const { run, job, error } = useJob<{ clips: Clip[]; queries: string[] }>(), [url, setUrl] = useState(''), [bad, setBad] = useState<ApiError | null>(null), [queries, setQueries] = useState<string[]>([]);
  const find = async () => { const r = await run(() => api<Job>('/clips/find', { json: { topicId } })); if (r) { setQueries(r.clips.length ? [] : r.queries); await onChange(); } };
  const add = async () => { try { const c = await api<Clip>('/clips', { json: { url, topicId } }); setUrl(''); setBad(null); await onChange(); go(`/shadow/${c.id}`); } catch (e) { setBad(e as ApiError); } };
  return (
    <div className="find">
      {clips.length > 0 && (
        <ul className="clips">
          {clips.map(c => (
            <li key={c.id}><a href={`#/shadow/${c.id}`}>
              <img src={`https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`} alt="" loading="lazy" width={160} height={90} />
              <span><strong>{c.title}</strong><small>{[c.channel, c.seconds > 0 && clock(c.seconds), c.segments.length > 0 && 'transcript ready'].filter(Boolean).join(' · ')}</small>{c.why && <span>{c.why}</span>}</span>
            </a></li>
          ))}
        </ul>
      )}
      <JobPanel job={job} error={error} onRetry={() => void find()} />
      {queries.length > 0 && <p>Your agent suggests these searches: {queries.map((q, i) => <span key={q}>{i > 0 && ', '}<a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">{q}</a></span>)}. Paste the link of the one you like. With <code>yt-dlp</code> installed, your agent searches by itself.</p>}
      <div className="row">
        {!job && !error && <Button icon="spark" onClick={() => void find()}>Find videos for this topic</Button>}
        <form className="row" onSubmit={e => { e.preventDefault(); void add(); }}><input aria-label="YouTube link" placeholder="or paste a YouTube link" value={url} onChange={e => { setUrl(e.target.value); setBad(null); }} /><Button type="submit" look="line" disabled={!url.trim()}>Add</Button></form>
      </div>
      <Problem error={bad} />
    </div>
  );
}

export function ClipPage({ id }: { id: string }) {
  const { data, error, reload } = useData<Clip[]>('/clips'), clip = data?.find(c => c.id === id);
  if (!data) return <Problem error={error} onRetry={reload} />;
  if (!clip) return <Empty title="This clip was removed."><Button onClick={() => go('/shadow')}>All clips</Button></Empty>;
  return (
    <>
      <header className="page-head"><div><a className="crumb" href="#/shadow">Shadow</a><h1 className="clip-title">{clip.title}</h1><p>{clip.channel}</p></div></header>
      <ClipPlayer clip={clip} />
      <section className="topic-foot"><Remove label="Remove this clip" onConfirm={async () => { await api(`/clips/${id}`, { method: 'DELETE' }); go('/shadow'); }} /></section>
    </>
  );
}
