import { useState } from 'react';
import { number, t } from '../../shared/i18n.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { Button, Problem, Sheet } from './ui.tsx';

type Preview = { token: string; cards: number; reviews: number; media: number; empty: number; decks: { name: string; cards: number }[]; sample: { front: string; back: string }[] };
type Done = { added: number; updated: number; unchanged: number };

export function AnkiImport({ onClose }: { onClose: (changed: boolean) => void }) {
  const { data: profiles } = useData<string[]>('/anki/profiles'), [preview, setPreview] = useState<Preview | null>(null), [decks, setDecks] = useState<string[]>([]), [keep, setKeep] = useState(true), [busy, setBusy] = useState(false), [done, setDone] = useState<Done | null>(null), [error, setError] = useState<ApiError | null>(null), { toast } = useApp();
  const act = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); } };
  const open = (path: string, body?: File) => act(async () => { const p = await api<Preview>(path, { method: 'POST', body, type: 'application/octet-stream' }); setPreview(p); setDecks(p.decks.map(d => d.name)); });
  const bring = () => act(async () => { const r = await api<Done>('/anki/import', { json: { token: preview!.token, keepSchedule: keep, decks } }); setDone(r); if (r.added) toast(t('{count} cards imported.', { count: r.added })); });
  const count = preview?.decks.filter(d => decks.includes(d.name)).reduce((n, d) => n + d.cards, 0) ?? 0;
  return (
    <Sheet title={t('Import from Anki')} onClose={() => onClose(!!done)} wide>
      {done ? (
        <><p><strong>{t('{count} cards added.', { count: done.added })}</strong> {done.updated > 0 && `${t('{count} cards updated with newer reviews.', { count: done.updated })} `}{done.unchanged > 0 && t('{n} already here.', { n: done.unchanged })}</p><Button onClick={() => onClose(true)}>{t('Done')}</Button></>
      ) : preview ? (
        <>
          <p>{t('{count} cards with {reviews} reviews.', { count: preview.cards, reviews: number(preview.reviews) })}{preview.media > 0 && ` ${t('{count} images or sounds will not be copied.', { count: preview.media })}`}</p>
          <fieldset className="deck-list"><legend>{t('Decks')}</legend>{preview.decks.map(d => <label key={d.name}><input type="checkbox" checked={decks.includes(d.name)} onChange={() => setDecks(decks.includes(d.name) ? decks.filter(x => x !== d.name) : [...decks, d.name])} /><bdi>{d.name.replaceAll('::', ' / ')}</bdi> <small className="mono">{d.cards}</small></label>)}</fieldset>
          <label className="switch"><input type="checkbox" checked={keep} onChange={() => setKeep(!keep)} /><span>{t('Keep my dates and reviews')}<small>{t('Turn it off to start every card from zero.')}</small></span></label>
          <Problem error={error} />
          <div className="row"><Button disabled={busy || !count} onClick={() => void bring()}>{busy ? t('One moment...') : t('Import {count} cards', { count })}</Button><Button look="plain" onClick={() => setPreview(null)}>{t('Back')}</Button></div>
        </>
      ) : (
        <>
          <p>{t('Your Anki collection is only read, never changed.')}</p>
          {profiles && profiles.length > 0 && <><h3>{t('Anki on this computer')}</h3><div className="row">{profiles.map(name => <Button key={name} look="line" disabled={busy} onClick={() => void open(`/anki/preview?profile=${encodeURIComponent(name)}`)}>{busy ? t('Reading...') : name}</Button>)}</div></>}
          <h3>{t('From a file')}</h3>
          <p className="hint">{t('In Anki, choose File, then Export, and include the scheduling information. Both .apkg and .colpkg work.')}</p>
          <label className="btn btn-line file">{t('Choose a file')}<input type="file" accept=".apkg,.colpkg" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void open('/anki/preview', f); e.target.value = ''; }} /></label>
          <Problem error={error} />
        </>
      )}
    </Sheet>
  );
}
