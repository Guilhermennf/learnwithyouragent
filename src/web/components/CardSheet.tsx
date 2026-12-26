import { useState } from 'react';
import { t } from '../../shared/i18n.ts';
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
    <Sheet title={card ? t('Edit card') : t('New card')} onClose={() => onClose(false)}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <Field label={say ? t('Situation') : t('Front of the card')} hint={say ? t('When would you say it? For example: you need more time in a meeting.') : undefined}>{id => <textarea id={id} rows={2} dir="auto" value={front} onChange={e => setFront(e.target.value)} required />}</Field>
        <Field label={say ? t('The sentence') : t('Back of the card')}>{id => <textarea id={id} rows={3} dir="auto" value={back} onChange={e => setBack(e.target.value)} required />}</Field>
        {say && card && <Field label={t('Hint')} hint={t('Words written as ____ show up as gaps.')}>{id => <textarea id={id} rows={2} dir="auto" value={hint} onChange={e => setHint(e.target.value)} />}</Field>}
        <Field label={t('Note')}>{id => <input id={id} dir="auto" value={note} onChange={e => setNote(e.target.value)} />}</Field>
        <Problem error={error} />
        <div className="row">
          <Button type="submit" disabled={!front.trim() || !back.trim()}>{t('Save')}</Button>
          {card && <Button look="line" onClick={() => void act(() => api(`/cards/${card.id}`, { method: 'PATCH', json: { suspended: !card.suspended } }))}>{card.suspended ? t('Bring back') : t('Pause')}</Button>}
          {card && (sure ? <Button look="ink" icon="trash" onClick={() => void act(() => api(`/cards/${card.id}`, { method: 'DELETE' }))}>{t('Delete for good')}</Button> : <Button look="plain" icon="trash" onClick={() => setSure(true)}>{t('Delete')}</Button>)}
        </div>
      </form>
    </Sheet>
  );
}
