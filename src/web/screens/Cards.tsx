import { useDeferredValue, useState } from 'react';
import type { Card, Job, Phrase } from '../../shared/schema.ts';
import { AnkiImport } from '../components/AnkiImport.tsx';
import { CardSheet } from '../components/CardSheet.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { Reviewer } from '../components/Reviewer.tsx';
import { Button, day, Empty, Field, Icon, PageHead, plural, Problem, Sheet } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';

export const ReviewScreen = () => <div className="review-page"><Reviewer limit={60} onDone={() => go('/')} doneLabel="Back to today" /></div>;

const strength = (c: Card) => (c.suspended ? 'Paused' : c.state === 0 ? 'New' : c.state !== 2 ? 'Learning' : c.stability >= 21 ? 'Solid' : 'Growing');

export function Cards() {
  const { state, refresh } = useApp(), [search, setSearch] = useState(''), query = useDeferredValue(search.trim());
  const { data, error, reload } = useData<Card[]>(`/cards?search=${encodeURIComponent(query)}`), [editing, setEditing] = useState<Card | 'new' | null>(null), [sheet, setSheet] = useState<'agent' | 'anki' | null>(null);
  const changed = async () => { await reload(); await refresh(); };
  const total = state.due + state.fresh;
  return (
    <>
      <PageHead title="Cards" lead="Whole sentences you answer out loud. They come back right before you would forget them.">
        <Button icon="cards" disabled={!total} onClick={() => go('/review')}>{total ? `Review ${plural(total, 'card')}` : 'Nothing due'}</Button>
      </PageHead>
      <div className="card-tools">
        <input type="search" aria-label="Search cards" placeholder="Search your cards" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="row">
          <Button small look="line" icon="plus" onClick={() => setEditing('new')}>New card</Button>
          <Button small look="line" icon="spark" onClick={() => setSheet('agent')}>From my notes</Button>
          <Button small look="line" icon="upload" onClick={() => setSheet('anki')}>Import from Anki</Button>
          <a className="btn btn-plain btn-small" {...saveFile('/api/export/anki')}>Export to Anki</a>
        </div>
      </div>
      <Problem error={error} onRetry={reload} />
      {data?.length === 0 && <Empty title={query ? 'No card matches this search.' : 'No cards yet.'}>{!query && <p>Finish a session, paste your notes, or bring your Anki deck. Your review history comes with it.</p>}</Empty>}
      {data && data.length > 0 && <ul className="group card-list">
        {data.map(c => (
          <li key={c.id}><button type="button" onClick={() => setEditing(c)}>
            <span><strong>{c.kind === 'say' ? c.back : c.front.split('\n')[0]}</strong><small>{c.kind === 'say' ? c.front : c.back.split('\n')[0]}</small></span>
            <span className="card-state"><b data-state={strength(c)}>{strength(c)}</b><small className="mono">{c.state === 0 || c.suspended ? '' : c.due <= Date.now() ? 'due' : day(c.due)}</small></span>
            <Icon name="chevron" size={18} />
          </button></li>
        ))}
      </ul>}
      {editing && <CardSheet card={editing === 'new' ? undefined : editing} onClose={did => { setEditing(null); if (did) void changed(); }} />}
      {sheet === 'agent' && <FromNotes onClose={did => { setSheet(null); if (did) void changed(); }} />}
      {sheet === 'anki' && <AnkiImport onClose={did => { setSheet(null); if (did) void changed(); }} />}
    </>
  );
}

function FromNotes({ onClose }: { onClose: (changed: boolean) => void }) {
  const [notes, setNotes] = useState(''), [drafts, setDrafts] = useState<(Phrase & { on: boolean })[] | null>(null), { run, job, error } = useJob<{ cards: Phrase[] }>(), [bad, setBad] = useState<ApiError | null>(null), { toast } = useApp();
  const ask = async () => { const r = await run(() => api<Job>('/cards/draft', { json: { notes } })); if (r) setDrafts(r.cards.map(c => ({ ...c, on: true }))); };
  const chosen = drafts?.filter(d => d.on) ?? [];
  const add = async () => { try { await api('/cards', { json: { source: 'agent', cards: chosen.map(({ on: _, ...c }) => c) } }); toast(`${plural(chosen.length, 'card')} added.`); onClose(true); } catch (e) { setBad(e as ApiError); } };
  return (
    <Sheet title="Cards from my notes" onClose={() => onClose(false)} wide>
      {!drafts ? (
        <>
          <Field label="Your notes" hint="Sentences you could not say, words you looked up, corrections from a call. Any language.">{id => <textarea id={id} rows={8} maxLength={12000} value={notes} onChange={e => setNotes(e.target.value)} />}</Field>
          <JobPanel job={job} error={error} onRetry={() => void ask()} />
          {!job && !error && <Button icon="spark" disabled={notes.trim().length < 3} onClick={() => void ask()}>Write the cards</Button>}
        </>
      ) : (
        <>
          <div className="keep"><ul className="group">{drafts.map((d, i) => <li key={i}><label data-on={d.on}><input type="checkbox" checked={d.on} onChange={() => setDrafts(drafts.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))} /><span><strong>{d.text}</strong><small>{d.situation}</small></span></label></li>)}</ul></div>
          <Problem error={bad} />
          <Button icon="plus" disabled={!chosen.length} onClick={() => void add()}>Add {plural(chosen.length, 'card')}</Button>
        </>
      )}
    </Sheet>
  );
}
