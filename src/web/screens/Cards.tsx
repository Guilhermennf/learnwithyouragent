import { useDeferredValue, useState } from 'react';
import { later, t } from '../../shared/i18n.ts';
import type { Card, Job, Phrase } from '../../shared/schema.ts';
import { AnkiImport } from '../components/AnkiImport.tsx';
import { CardSheet } from '../components/CardSheet.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Reviewer } from '../components/Reviewer.tsx';
import { Button, day, Empty, Field, Icon, Problem, Sheet } from '../components/ui.tsx';
import { UsageMeter } from '../components/Usage.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob, useSaid } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';

export const ReviewScreen = () => <div className="review-page"><div className="page-tools"><UsageMeter small /></div><Reviewer limit={60} onDone={() => go('/')} doneLabel={t('Back to today')} /></div>;

/** Also the name for the colour in app.css. */
const strength = (c: Card) => (c.suspended ? later('Paused') : c.state === 0 ? later('New') : c.state !== 2 ? later('Learning') : c.stability >= 21 ? later('Solid') : later('Growing'));

export function Cards() {
  const { state, refresh } = useApp(), [search, setSearch] = useState(''), query = useDeferredValue(search.trim());
  const { data, error, reload } = useData<Card[]>(`/cards?search=${encodeURIComponent(query)}`, true), [editing, setEditing] = useState<Card | 'new' | null>(null), [sheet, setSheet] = useState<'common' | 'notes' | 'anki' | null>(null), said = useSaid(), demo = state.on === 'demo';
  const changed = async () => { await reload(); await refresh(); };
  const total = state.due + state.fresh;
  return (
    <>
      <PageHead title={t('Cards')} lead={t('Whole sentences that you say out loud. They come back right before you would forget them.')}>
        <Button icon="cards" disabled={!total} onClick={() => go('/review')}>{total ? t('Review {count} cards', { count: total }) : t('Nothing for now')}</Button>
      </PageHead>
      <div className="card-tools">
        <input type="search" aria-label={t('Search your cards')} placeholder={t('Search your cards')} value={search} onChange={e => setSearch(e.target.value)} />
        <div className="row">
          <Button small look="line" icon="plus" onClick={() => setEditing('new')}>{t('New card')}</Button>
          {!demo && <>
            <Button small look="line" icon="spark" onClick={() => setSheet('common')}>{t('Most used words')}</Button>
            <Button small look="line" icon="spark" onClick={() => setSheet('notes')}>{t('From my notes')}</Button>
            <Button small look="line" icon="upload" onClick={() => setSheet('anki')}>{t('Import from Anki')}</Button>
            <a className="btn btn-plain btn-small" {...saveFile('/api/export/anki')}>{t('Export to Anki')}</a>
          </>}
        </div>
      </div>
      <Problem error={error} onRetry={reload} />
      {data?.length === 0 && <Empty title={query ? t('No card matches this search.') : t('No cards yet.')}>{!query && <p>{t('Finish a session, paste your notes, or bring your cards from Anki, with their dates.')}</p>}</Empty>}
      {data && data.length > 0 && <ul className="group card-list">
        {data.map(c => (
          <li key={c.id}><button type="button" onClick={() => setEditing(c)}>
            <span>{c.kind === 'say' ? <strong {...said}>{c.back}</strong> : <strong dir="auto">{c.front.split('\n')[0]}</strong>}<small dir="auto">{c.kind === 'say' ? c.front : c.back.split('\n')[0]}</small></span>
            <span className="card-state"><b data-state={strength(c)}>{t(strength(c))}</b><small className="mono">{c.state === 0 || c.suspended ? '' : c.due <= Date.now() ? t('today') : day(c.due)}</small></span>
            <Icon name="chevron" size={18} />
          </button></li>
        ))}
      </ul>}
      {editing && <CardSheet card={editing === 'new' ? undefined : editing} onClose={did => { setEditing(null); if (did) void changed(); }} />}
      {(sheet === 'common' || sheet === 'notes') && <Drafts common={sheet === 'common'} onClose={did => { setSheet(null); if (did) void changed(); }} />}
      {sheet === 'anki' && <AnkiImport onClose={did => { setSheet(null); if (did) void changed(); }} />}
    </>
  );
}

/** New cards that the AI writes: from the learner's notes, or with the words that people use most. The learner picks the ones to keep. */
function Drafts({ common, onClose }: { common: boolean; onClose: (changed: boolean) => void }) {
  const [notes, setNotes] = useState(''), [drafts, setDrafts] = useState<(Phrase & { on: boolean })[] | null>(null), { run, job, error } = useJob<{ cards: Phrase[] }>(), [bad, setBad] = useState<ApiError | null>(null), { toast } = useApp(), said = useSaid();
  const ask = async () => { const r = await run(() => api<Job>('/cards/draft', { json: common ? {} : { notes } })); if (r) setDrafts(r.cards.map(c => ({ ...c, on: true }))); };
  const chosen = drafts?.filter(d => d.on) ?? [];
  const add = async () => { try { await api('/cards', { json: { source: 'agent', cards: chosen.map(({ on: _, ...c }) => c) } }); toast(t('{count} cards added.', { count: chosen.length })); onClose(true); } catch (e) { setBad(e as ApiError); } };
  return (
    <Sheet title={common ? t('Most used words') : t('Cards from my notes')} onClose={() => onClose(false)} wide>
      {!drafts ? (
        <>
          {common ? <p>{t('Your AI writes ten sentences for your level, with the words that people use most in everyday life and in what you need the language for. It leaves out what is already in your cards.')}</p>
            : <Field label={t('Your notes')} hint={t('Sentences you could not say, words you looked up, corrections from a call. Any language.')}>{id => <textarea id={id} rows={8} maxLength={12000} dir="auto" value={notes} onChange={e => setNotes(e.target.value)} />}</Field>}
          <JobPanel job={job} error={error} onRetry={() => void ask()} />
          {!job && !error && <Button icon="spark" disabled={!common && notes.trim().length < 3} onClick={() => void ask()}>{t('Write the cards')}</Button>}
        </>
      ) : (
        <>
          <div className="keep"><ul className="group">{drafts.map((d, i) => <li key={i}><label data-on={d.on}><input type="checkbox" checked={d.on} onChange={() => setDrafts(drafts.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))} /><span><strong {...said}>{d.text}</strong><small dir="auto">{d.situation}</small></span></label></li>)}</ul></div>
          <Problem error={bad} />
          <Button icon="plus" disabled={!chosen.length} onClick={() => void add()}>{t('Add {count} cards', { count: chosen.length })}</Button>
        </>
      )}
    </Sheet>
  );
}
