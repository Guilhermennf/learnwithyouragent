import { createEmptyCard, fsrs, type Card as FsrsCard, type Grade } from 'ts-fsrs';
import { number, t } from '../shared/i18n.ts';
import type { Card, Phrase, QueueCard } from '../shared/schema.ts';
import { makeGap } from '../shared/text.ts';
import { uid, type DB } from './db.ts';

type CardRow = {
  id: string; kind: Card['kind']; front: string; hint: string; back: string; note: string; said: string; deck: string;
  topic_id: string | null; source: string; state: number; due: number; stability: number; difficulty: number; reps: number;
  lapses: number; step: number; days: number; last_review: number | null; suspended: number;
  created_at: number; updated_at: number; deleted_at: number | null;
};

const DAY = 86_400_000;
const LEARN_AHEAD = 20 * 60_000;

/** The study day ends at 4 am, so a late-night session still counts as today. */
export function dayStart(now = Date.now()) {
  const d = new Date(now - 4 * 3_600_000);
  d.setHours(4, 0, 0, 0);
  return d.getTime();
}

const toCard = (r: CardRow): Card => ({
  id: r.id, kind: r.kind, front: r.front, hint: r.hint, back: r.back, note: r.note, said: r.said, deck: r.deck, topicId: r.topic_id,
  source: r.source, state: r.state, due: r.due, stability: r.stability, difficulty: r.difficulty, reps: r.reps, lapses: r.lapses,
  suspended: !!r.suspended, createdAt: r.created_at,
});

const toFsrs = (r: CardRow, now: number): FsrsCard => r.state === 0
  ? createEmptyCard(new Date(now))
  : {
      ...createEmptyCard(new Date(r.due)),
      stability: r.stability, difficulty: r.difficulty, reps: r.reps, lapses: r.lapses, state: r.state,
      learning_steps: r.step, scheduled_days: r.days, last_review: r.last_review ? new Date(r.last_review) : undefined,
    } as FsrsCard;

const fromFsrs = (c: FsrsCard) => ({
  state: c.state as number, due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty, reps: c.reps, lapses: c.lapses,
  step: c.learning_steps, days: c.scheduled_days, last_review: c.last_review ? c.last_review.getTime() : null,
});

export function humanInterval(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return t('{n} min', { n: min });
  if (ms < DAY * 0.9) return t('{n} h', { n: Math.round(min / 60) });
  const days = Math.max(1, Math.round(ms / DAY));
  if (days < 45) return t('{n} d', { n: days });
  const months = Math.round(days / 30.4), years = days / 365;
  return days < 365 ? t('{number} mo', { count: months, number: months }) : t('{number} y', { count: years, number: number(years, 1) });
}

export function cardStore(db: DB) {
  const scheduler = () => fsrs({ request_retention: db.settings.get().retention, enable_fuzz: true, enable_short_term: true });
  const live = 'deleted_at IS NULL AND suspended = 0';

  const add = (c: Partial<Card> & { front: string; back: string }): Card => {
    const now = Date.now();
    const row: CardRow = {
      id: c.id ?? uid(), kind: c.kind ?? 'say', front: c.front.trim(), hint: c.hint?.trim() ?? '', back: c.back.trim(), note: c.note?.trim() ?? '',
      said: c.said?.trim() ?? '', deck: c.deck ?? '', topic_id: c.topicId ?? null, source: c.source ?? 'you',
      state: 0, due: now, stability: 0, difficulty: 0, reps: 0, lapses: 0, step: 0, days: 0, last_review: null, suspended: 0,
      created_at: now, updated_at: now, deleted_at: null,
    };
    // The same sentence twice only wastes review time, so keep the card that already has history.
    const twin = db.get<CardRow>('SELECT * FROM cards WHERE deleted_at IS NULL AND lower(trim(back)) = lower(?)', row.back);
    if (twin) return toCard(twin);
    db.put('cards', row);
    return toCard(row);
  };

  const fromPhrase = (p: Phrase & { said?: string }, extra: { topicId?: string | null; source: string; deck?: string }) =>
    add({ kind: 'say', front: p.situation, hint: makeGap(p.text, p.gap), back: p.text, note: p.tip, said: p.said ?? '', ...extra });

  const introducedToday = () => db.get<{ n: number }>('SELECT count(DISTINCT card_id) n FROM reviews WHERE at >= ? AND state = 0 AND deleted_at IS NULL', dayStart())!.n;

  const counts = () => {
    const now = Date.now(), end = dayStart(now) + DAY;
    const due = db.get<{ n: number }>(`SELECT count(*) n FROM cards WHERE ${live} AND ((state = 2 AND due < ?) OR (state IN (1,3) AND due < ?))`, end, now + LEARN_AHEAD)!.n;
    const waiting = db.get<{ n: number }>(`SELECT count(*) n FROM cards WHERE ${live} AND state = 0`)!.n;
    return { due, fresh: Math.min(waiting, Math.max(0, db.settings.get().newPerDay - introducedToday())) };
  };

  /** Learning cards that are ready, then reviews (oldest first), then a few new ones. */
  const queue = (limit = 30): QueueCard[] => {
    const now = Date.now(), end = dayStart(now) + DAY;
    const learning = db.all<CardRow>(`SELECT * FROM cards WHERE ${live} AND state IN (1,3) AND due <= ? ORDER BY due LIMIT ?`, now, limit);
    const review = db.all<CardRow>(`SELECT * FROM cards WHERE ${live} AND state = 2 AND due < ? ORDER BY due LIMIT ?`, end, limit);
    const fresh = db.all<CardRow>(`SELECT * FROM cards WHERE ${live} AND state = 0 ORDER BY created_at LIMIT ?`, counts().fresh);
    let rows = [...learning, ...review, ...fresh].slice(0, limit);
    // Nothing else left: bring forward the cards still inside their first few minutes.
    if (!rows.length) rows = db.all<CardRow>(`SELECT * FROM cards WHERE ${live} AND state IN (1,3) AND due <= ? ORDER BY due LIMIT ?`, now + LEARN_AHEAD, limit);
    const f = scheduler();
    return rows.map(r => {
      const options = f.repeat(toFsrs(r, now), new Date(now));
      return { ...toCard(r), next: ([1, 2, 3, 4] as Grade[]).map(g => humanInterval(options[g].card.due.getTime() - now)) as QueueCard['next'] };
    });
  };

  const review = (id: string, grade: number, ms = 0) => db.tx(() => {
    const row = db.get<CardRow>('SELECT * FROM cards WHERE id = ? AND deleted_at IS NULL', id);
    if (!row) return null;
    const now = Date.now();
    const { card } = scheduler().next(toFsrs(row, now), new Date(now), grade as Grade);
    db.put('reviews', { id: uid(), card_id: id, at: now, grade, state: row.state, ms: Math.min(ms, 120_000), before: JSON.stringify(row), updated_at: now, deleted_at: null });
    db.patch('cards', id, fromFsrs(card));
    return toCard(db.get<CardRow>('SELECT * FROM cards WHERE id = ?', id)!);
  });

  const undo = () => db.tx(() => {
    const last = db.get<{ id: string; card_id: string; before: string }>('SELECT * FROM reviews WHERE deleted_at IS NULL AND before IS NOT NULL AND at > ? ORDER BY at DESC LIMIT 1', Date.now() - 3_600_000);
    if (!last) return null;
    const { id: _, updated_at: __, ...before } = JSON.parse(last.before) as CardRow;
    db.patch('cards', last.card_id, before);
    db.patch('reviews', last.id, { deleted_at: Date.now() });
    return toCard(db.get<CardRow>('SELECT * FROM cards WHERE id = ?', last.card_id)!);
  });

  const list = (search = '', limit = 500) => db.all<CardRow>(
    `SELECT * FROM cards WHERE deleted_at IS NULL AND (? = '' OR front LIKE ? OR back LIKE ? OR said LIKE ? OR deck LIKE ?) ORDER BY created_at DESC LIMIT ?`,
    search, ...Array<string>(4).fill(`%${search}%`), limit).map(toCard);

  const edit = (id: string, c: Partial<Pick<Card, 'front' | 'hint' | 'back' | 'note' | 'deck' | 'suspended'>>) => {
    const { suspended, ...text } = c;
    db.patch('cards', id, { ...text, ...(suspended === undefined ? {} : { suspended: suspended ? 1 : 0 }) });
    const row = db.get<CardRow>('SELECT * FROM cards WHERE id = ?', id);
    return row ? toCard(row) : null;
  };
  const remove = (id: string) => db.patch('cards', id, { deleted_at: Date.now() });
  /** The newest sentences, so that nobody writes them a second time. */
  const sentences = (limit: number) => db.all<{ back: string }>('SELECT back FROM cards WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT ?', limit).map(r => r.back.slice(0, 160));

  return { add, fromPhrase, counts, queue, review, undo, list, edit, remove, sentences };
}
export type CardStore = ReturnType<typeof cardStore>;
