import { useState } from 'react';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { Button, plural, Problem, Sheet } from './ui.tsx';

type Preview = { token: string; cards: number; reviews: number; media: number; empty: number; decks: { name: string; cards: number }[]; sample: { front: string; back: string }[] };
type Done = { added: number; updated: number; unchanged: number };

export function AnkiImport({ onClose }: { onClose: (changed: boolean) => void }) {
  const { data: profiles } = useData<string[]>('/anki/profiles'), [preview, setPreview] = useState<Preview | null>(null), [decks, setDecks] = useState<string[]>([]), [keep, setKeep] = useState(true), [busy, setBusy] = useState(false), [done, setDone] = useState<Done | null>(null), [error, setError] = useState<ApiError | null>(null), { toast } = useApp();
  const act = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); } };
  const open = (path: string, body?: File) => act(async () => { const p = await api<Preview>(path, { method: 'POST', body, type: 'application/octet-stream' }); setPreview(p); setDecks(p.decks.map(d => d.name)); });
  const bring = () => act(async () => { const r = await api<Done>('/anki/import', { json: { token: preview!.token, keepSchedule: keep, decks } }); setDone(r); if (r.added) toast(`${plural(r.added, 'card')} imported.`); });
  const count = preview?.decks.filter(d => decks.includes(d.name)).reduce((n, d) => n + d.cards, 0) ?? 0;
  return (
    <Sheet title="Import from Anki" onClose={() => onClose(!!done)} wide>
      {done ? (
        <><p><strong>{plural(done.added, 'card')} added.</strong> {done.updated > 0 && `${plural(done.updated, 'card')} updated with newer reviews. `}{done.unchanged > 0 && `${done.unchanged} already here.`}</p><Button onClick={() => onClose(true)}>Done</Button></>
      ) : preview ? (
        <>
          <p><strong>{plural(preview.cards, 'card')}</strong> with {plural(preview.reviews, 'review')} of history.{preview.media > 0 && ` ${plural(preview.media, 'image or sound', 'images and sounds')} will not be copied.`}</p>
          <fieldset className="deck-list"><legend>Decks</legend>{preview.decks.map(d => <label key={d.name}><input type="checkbox" checked={decks.includes(d.name)} onChange={() => setDecks(decks.includes(d.name) ? decks.filter(x => x !== d.name) : [...decks, d.name])} />{d.name.replaceAll('::', ' / ')} <small className="mono">{d.cards}</small></label>)}</fieldset>
          <label className="switch"><input type="checkbox" checked={keep} onChange={() => setKeep(!keep)} /><span>Keep my schedule and history<small>Turn off to start every card from zero.</small></span></label>
          <Problem error={error} />
          <div className="row"><Button disabled={busy || !count} onClick={() => void bring()}>{busy ? 'Importing...' : `Import ${plural(count, 'card')}`}</Button><Button look="plain" onClick={() => setPreview(null)}>Back</Button></div>
        </>
      ) : (
        <>
          <p>Your Anki collection is only read, never changed.</p>
          {profiles && profiles.length > 0 && <><h3>Anki on this computer</h3><div className="row">{profiles.map(name => <Button key={name} look="line" disabled={busy} onClick={() => void open(`/anki/preview?profile=${encodeURIComponent(name)}`)}>{busy ? 'Reading...' : name}</Button>)}</div></>}
          <h3>From a file</h3>
          <p className="hint">In Anki choose File, Export, and tick "Include scheduling information". Both .apkg and .colpkg work.</p>
          <label className="btn btn-line file">Choose a file<input type="file" accept=".apkg,.colpkg" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void open('/anki/preview', f); e.target.value = ''; }} /></label>
          <Problem error={error} />
        </>
      )}
    </Sheet>
  );
}
