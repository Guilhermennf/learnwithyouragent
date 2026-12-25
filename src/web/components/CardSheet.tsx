import { useState } from 'react';
import type { Card } from '../../shared/schema.ts';
import { makeGap } from '../../shared/text.ts';
import { api, type ApiError } from '../lib/api.ts';
import { Button, Field, Problem, Sheet } from './ui.tsx';

/** Add a card, or change one. */
export function CardSheet({ card, onClose }: { card?: Card; onClose: (changed: boolean) => void }) {
  const say = !card || card.kind === 'say';
  const [front, setFront] = useState(card?.front ?? ''), [back, setBack] = useState(card?.back ?? ''), [note, setNote] = useState(card?.note ?? ''), [hint, setHint] = useState(card?.hint ?? ''), [error, setError] = useState<ApiError | null>(null), [sure, setSure] = useState(false);
  const act = async (work: () => Promise<unknown>) => { try { await work(); onClose(true); } catch (e) { setError(e as ApiError); } };
  const save = () => act(() => card
    ? api(`/cards/${card.id}`, { method: 'PATCH', json: { front, back, note, hint: say && back !== card.back && hint === card.hint ? makeGap(back) : hint } })
    : api('/cards', { json: { source: 'you', cards: [{ situation: front, text: back, tip: note, gap: hint }] } }));
  return (
    <Sheet title={card ? 'Edit card' : 'New card'} onClose={() => onClose(false)}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <Field label={say ? 'Situation' : 'Front'} hint={say ? 'When would you say it? "You need more time in a meeting."' : undefined}>{id => <textarea id={id} rows={2} value={front} onChange={e => setFront(e.target.value)} required />}</Field>
        <Field label={say ? 'The sentence' : 'Back'}>{id => <textarea id={id} rows={3} value={back} onChange={e => setBack(e.target.value)} required />}</Field>
        {say && card && <Field label="Hint" hint="Words written as ____ show up as gaps.">{id => <textarea id={id} rows={2} value={hint} onChange={e => setHint(e.target.value)} />}</Field>}
        <Field label="Note">{id => <input id={id} value={note} onChange={e => setNote(e.target.value)} />}</Field>
        <Problem error={error} />
        <div className="row">
          <Button type="submit" disabled={!front.trim() || !back.trim()}>Save</Button>
          {card && <Button look="line" onClick={() => void act(() => api(`/cards/${card.id}`, { method: 'PATCH', json: { suspended: !card.suspended } }))}>{card.suspended ? 'Bring back' : 'Pause card'}</Button>}
          {card && (sure ? <Button look="voice" icon="trash" onClick={() => void act(() => api(`/cards/${card.id}`, { method: 'DELETE' }))}>Delete for good</Button> : <Button look="plain" icon="trash" onClick={() => setSure(true)}>Delete</Button>)}
        </div>
      </form>
    </Sheet>
  );
}
