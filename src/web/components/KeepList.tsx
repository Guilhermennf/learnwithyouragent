import { useEffect, useMemo, useState, type RefObject } from 'react';
import { t } from '../../shared/i18n.ts';
import type { Card, Lesson, Phrase, Talk } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { useApp, useSaid } from '../lib/app.tsx';
import { Button, Icon, Problem } from './ui.tsx';

type Candidate = Phrase & { said?: string; from: 'talk' | 'lesson' };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Lets the page around the list do the saving, so a session ends with one button. */
export type Keeper = { save: RefObject<(() => Promise<void>) | null>; onCount: (n: number) => void };

/** Your own corrections first: they are the sentences you really needed. */
export function KeepList({ talks, lesson, topicId, keeper }: { talks: Talk[]; lesson: Lesson | null; topicId: string | null; keeper?: Keeper }) {
  const { toast, refresh } = useApp(), said = useSaid(), [known, setKnown] = useState<string[] | null>(null), [picked, setPicked] = useState<Set<string> | null>(null), [error, setError] = useState<ApiError | null>(null);
  useEffect(() => { api<Card[]>('/cards').then(all => setKnown(all.map(c => c.back)), setError); }, []);
  const list = useMemo(() => {
    if (!known) return null;
    const fixes: Candidate[] = talks.flatMap(x => x.feedback?.fixes ?? []).filter(f => f.situation).map(f => ({ situation: f.situation, gap: f.gap, text: f.better, tip: f.why, said: f.said, from: 'talk' }));
    const all: Candidate[] = [...fixes, ...(lesson?.phrases ?? []).map(p => ({ ...p, from: 'lesson' as const }))];
    return all.filter((c, i) => !known.some(k => same(k, c.text)) && all.findIndex(x => same(x.text, c.text)) === i);
  }, [known, talks, lesson]);
  // Three to five new sentences a day is what most people can keep up with.
  const on = picked ?? new Set((list ?? []).slice(0, Math.max(3, Math.min(5, (list ?? []).filter(c => c.from === 'talk').length))).map(c => c.text));
  const chosen = (list ?? []).filter(c => on.has(c.text));
  const save = async () => {
    for (const source of ['talk', 'lesson'] as const) {
      const cards = chosen.filter(c => c.from === source).map(({ from: _, ...c }) => c);
      if (cards.length) await api('/cards', { json: { source, topicId, cards } });
    }
    setKnown(k => [...(k ?? []), ...chosen.map(c => c.text)]); setPicked(null);
    toast(t('{count} sentences added to your cards.', { count: chosen.length }));
  };
  useEffect(() => { if (keeper) { keeper.save.current = chosen.length ? save : null; keeper.onCount(chosen.length); } });
  useEffect(() => () => { if (keeper) keeper.save.current = null; }, []);
  if (!list) return <><Problem error={error} />{!error && <p className="quiet">{t('One moment...')}</p>}</>;
  if (!list.length) return <p><Icon name="check" size={18} /> {t('Every sentence from today is already in your cards.')}</p>;

  const flip = (text: string) => { const next = new Set(on); if (!next.delete(text)) next.add(text); setPicked(next); };
  const keep = async () => { try { await save(); void refresh(); } catch (e) { setError(e as ApiError); } };
  return (
    <div className="keep">
      <ul className="group">
        {list.map(c => (
          <li key={c.text}>
            <label data-on={on.has(c.text)}>
              <input type="checkbox" checked={on.has(c.text)} onChange={() => flip(c.text)} />
              <span><strong {...said}>{c.text}</strong><small>{c.from === 'talk' && `${t('From your talk.')} `}<bdi>{c.situation}</bdi></small></span>
            </label>
          </li>
        ))}
      </ul>
      <Problem error={error} />
      {!keeper && <Button icon="plus" disabled={!chosen.length} onClick={() => void keep()}>{t('Keep {count} sentences', { count: chosen.length })}</Button>}
    </div>
  );
}
