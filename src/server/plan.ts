// The plan moves forward one finished session at a time, never by calendar date.
// Miss three days and you continue exactly where you stopped: nothing to catch up on.
import type { AppState, Block, Drill, Plan, PlanDraft, Profile, Session } from '../shared/schema.ts';
import { blockMinutes } from '../shared/drills.ts';
import { dayStart } from './cards.ts';
import { uid, type DB } from './db.ts';
import type { TopicStore } from './topics.ts';

const DAY = 86_400_000;

/** One topic per unit, a different way of speaking about it in every session. */
export const PATTERNS: Record<number, Drill[]> = {
  3: ['talk', 'roleplay', '432'],
  4: ['talk', 'roleplay', '432', 'anchor'],
  5: ['talk', 'respond', 'roleplay', '432', 'anchor'],
  6: ['talk', 'respond', 'roleplay', '432', 'write', 'anchor'],
  7: ['talk', 'respond', 'roleplay', '432', 'write', 'human', 'anchor'],
};

type Row = { id: string; plan_id: string; unit: number; step: number; drill: Drill; short: number; minutes: string; done: string; started_at: number; finished_at: number | null };
const toSession = (r: Row): Session => ({
  id: r.id, planId: r.plan_id, unit: r.unit, step: r.step, drill: r.drill, short: !!r.short, minutes: JSON.parse(r.minutes), done: JSON.parse(r.done),
  startedAt: r.started_at, finishedAt: r.finished_at,
});

export function planStore(db: DB, topics: TopicStore) {
  const profile = () => db.kv.get<Profile>('profile');
  const current = (): Plan | null => {
    const r = db.get<{ id: string; body: string; created_at: number }>('SELECT * FROM plans WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1');
    return r ? { ...JSON.parse(r.body), id: r.id, createdAt: r.created_at } : null;
  };

  const save = (draft: PlanDraft, madeBy: string): Plan => {
    const known = topics.list();
    const units = draft.units.map(u => {
      const match = known.find(t => t.id === u.topicId) ?? known.find(t => t.title.toLowerCase() === u.title.toLowerCase());
      return { ...u, title: match?.title ?? u.title, topicId: match?.id ?? topics.create({ title: u.title, outcome: u.outcome, source: 'plan' }).id };
    });
    const now = Date.now();
    db.put('plans', { id: uid(), body: JSON.stringify({ ...draft, units, madeBy }), created_at: now, updated_at: now, deleted_at: null });
    return current()!;
  };

  /** Works without any agent: the learner's own topics first, then the pack in order. */
  const starter = (p: Profile): PlanDraft => {
    const known = topics.list(), finished = new Set(db.all<{ body: string }>('SELECT body FROM plans WHERE deleted_at IS NULL').flatMap(r => (JSON.parse(r.body) as Plan).units.map(u => u.topicId)));
    const wanted = p.topics.map(w => known.find(t => t.id === w || t.title.toLowerCase() === w.toLowerCase()) ?? { id: '', title: w, outcome: `Explain ${w} out loud in 90 seconds` });
    const rest = known.filter(t => !wanted.some(w => w.id === t.id) && !finished.has(t.id));
    return {
      summary: `One topic at a time, spoken a different way in every session.${wanted.length ? ' You start with the topics you picked.' : ''}`,
      focus: [
        { name: 'Main point first', why: 'Listeners follow you when the answer comes before the details.' },
        { name: 'Whole sentences', why: 'Ready-made sentences come out faster than words you still have to join.' },
      ],
      units: [...wanted, ...rest].slice(0, 4).map(t => ({ topicId: t.id, title: t.title, why: wanted.some(w => w.title === t.title) ? 'You asked for this one.' : 'Next in the pack.', outcome: t.outcome })),
    };
  };

  const finishedIn = (planId: string) => db.get<{ n: number }>('SELECT count(*) n FROM sessions WHERE plan_id = ? AND finished_at IS NOT NULL AND deleted_at IS NULL', planId)!.n;

  /**
   * The first way of speaking that is still missing in the newest topic. It looks at what was done instead of counting
   * sessions, so nothing shifts when the learner changes how many they want, or finishes the same one on two computers.
   */
  const place = (planId: string, pattern: Drill[]) => {
    const done = db.all<{ unit: number; drill: Drill }>('SELECT unit, drill FROM sessions WHERE plan_id = ? AND finished_at IS NOT NULL AND deleted_at IS NULL', planId);
    const unit = Math.max(0, ...done.map(s => s.unit)), drills = done.filter(s => s.unit === unit).map(s => s.drill);
    const step = drills.includes('anchor') ? -1 : pattern.findIndex(d => !drills.includes(d)); // "before and after" always closes a topic
    return step < 0 ? { unit: unit + 1, step: 0 } : { unit, step };
  };

  const next = (): AppState['next'] => {
    const plan = current(), p = profile();
    if (!plan || !p) return null;
    const pattern = PATTERNS[p.sessionsPerUnit], { unit, step } = place(plan.id, pattern);
    if (unit >= plan.units.length) return null; // every unit finished: time for a new plan
    return { unit, step, steps: pattern.length, drill: pattern[step], topicId: plan.units[unit].topicId, title: plan.units[unit].title };
  };

  /** An unfinished session stays open until the study day ends. */
  const open = (): Session | null => {
    const r = db.get<Row>('SELECT * FROM sessions WHERE finished_at IS NULL AND deleted_at IS NULL AND started_at >= ? ORDER BY started_at DESC LIMIT 1', dayStart());
    return r && r.plan_id === current()?.id ? toSession(r) : null;
  };
  const start = (short: boolean, cards: { due: number; fresh: number }): Session | null => {
    const already = open(), n = next(), p = profile(), plan = current(), recall = cards.due + cards.fresh > 0;
    if (already && already.short === short) return already;
    if (!n || !p || !plan) return null;
    if (already) { db.patch('sessions', already.id, { short: short ? 1 : 0, minutes: JSON.stringify(blockMinutes(p.minutes, short, recall)) }); return open(); }
    const now = Date.now();
    db.put('sessions', { id: uid(), plan_id: plan.id, unit: n.unit, step: n.step, drill: n.drill, short: short ? 1 : 0, minutes: JSON.stringify(blockMinutes(p.minutes, short, recall)), done: recall ? '{}' : '{"recall":0}', started_at: now, finished_at: null, updated_at: now, deleted_at: null });
    return open();
  };
  const finishBlock = (id: string, block: Block, minutes: number) => {
    const r = db.get<Row>('SELECT * FROM sessions WHERE id = ?', id);
    if (!r) return null;
    db.patch('sessions', id, { done: JSON.stringify({ ...JSON.parse(r.done), [block]: Math.round(minutes * 10) / 10 }) });
    return toSession(db.get<Row>('SELECT * FROM sessions WHERE id = ?', id)!);
  };
  const finish = (id: string) => { db.patch('sessions', id, { finished_at: Date.now() }); };

  /** Monday to Sunday: minutes of the learner's own voice, the number this app is about. */
  const week = () => {
    const monday = new Date(dayStart());
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const from = monday.getTime();
    const spoken = db.get<{ s: number | null }>('SELECT sum(spoken) s FROM talks WHERE deleted_at IS NULL AND created_at >= ?', from)!.s ?? 0;
    const finished = db.all<{ finished_at: number }>('SELECT finished_at FROM sessions WHERE finished_at >= ? AND deleted_at IS NULL', from);
    const days = Array.from({ length: 7 }, (_, i) => finished.some(s => Math.floor((dayStart(s.finished_at) - from + DAY / 2) / DAY) === i));
    return { minutes: Math.round(spoken / 6) / 10, sessions: finished.length, days };
  };

  /** Short text for the agent when it plans the next units. */
  const history = () => {
    const plan = current();
    if (!plan) return '';
    const fixes = db.all<{ feedback: string }>('SELECT feedback FROM talks WHERE feedback IS NOT NULL AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 8')
      .flatMap(t => (JSON.parse(t.feedback).fixes as { said: string; better: string; kind: string }[]).slice(0, 2)).map(f => `- (${f.kind}) "${f.said}" -> "${f.better}"`);
    return [`Units so far: ${plan.units.map(u => u.title).join(', ')}. Sessions finished: ${finishedIn(plan.id)}.`, fixes.length ? `Recent corrections:\n${fixes.join('\n')}` : ''].filter(Boolean).join('\n');
  };

  return { profile, current, save, starter, next, open, start, finishBlock, finish, week, history };
}
export type PlanStore = ReturnType<typeof planStore>;
