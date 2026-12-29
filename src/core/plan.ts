// The plan moves forward one finished session at a time, never by calendar date.
// Miss three days and you continue exactly where you stopped: nothing to catch up on.
import { blockMinutes } from '../shared/drills.ts';
import { t } from '../shared/i18n.ts';
import { PURPOSE_INFO } from '../shared/purposes.ts';
import type { AppState, Block, Drill, Plan, PlanDraft, PlanUnit, Profile, Purpose, Session, Topic } from '../shared/schema.ts';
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
  /** A profile from an older version misses some answers. */
  const profile = (): Profile | null => { const p = db.kv.get<Profile>('profile'); return p ? { ...p, purposes: p.purposes ?? [], explain: p.explain ?? 'target', stuck: p.stuck ?? '' } : null; };
  const current = (): Plan | null => {
    const r = db.get<{ id: string; body: string; created_at: number }>('SELECT * FROM plans WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1');
    return r ? { ...JSON.parse(r.body), id: r.id, createdAt: r.created_at } : null;
  };

  /** The topic with this id or this name, or a new one. */
  const topicFor = (u: { topicId: string; title: string; outcome: string; notes?: string }, known: Topic[]) =>
    known.find(x => x.id === u.topicId) ?? known.find(x => x.title.toLowerCase() === u.title.trim().toLowerCase()) ?? topics.create({ title: u.title, outcome: u.outcome, notes: u.notes, source: 'plan' });

  const save = (draft: PlanDraft, madeBy: string): Plan => {
    const known = topics.list(), units = draft.units.map(u => { const topic = topicFor(u, known); return { ...u, title: topic.title, topicId: topic.id }; }), now = Date.now();
    db.put('plans', { id: uid(), body: JSON.stringify({ ...draft, units, madeBy }), created_at: now, updated_at: now, deleted_at: null });
    return current()!;
  };

  /**
   * Works without any AI. The learner's own topics come first. Then every purpose gets its turn: the ready-made lessons
   * for it, the ones that share a word with the goal before the others, and after them the moments in PURPOSE_INFO.
   */
  const starter = (p: Profile): PlanDraft => {
    type Unit = PlanDraft['units'][number];
    const known = topics.list(), pack = topics.pack(), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const before = db.all<{ body: string }>('SELECT body FROM plans WHERE deleted_at IS NULL').flatMap(r => (JSON.parse(r.body) as Plan).units);
    const done = (u: Unit) => before.some(b => (u.topicId ? b.topicId === u.topicId : same(b.title, u.title)));
    const goal = new Set(`${p.goal} ${p.role}`.toLowerCase().match(/[\p{L}\d]{3,}/gu)), fits = (x: Unit) => (`${x.title} ${x.outcome}`.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).filter(w => goal.has(w)).length;

    const units: Unit[] = p.topics.map(w => { const x = known.find(k => k.id === w || same(k.title, w)); return { topicId: x?.id ?? '', title: x?.title ?? w, why: t('You asked for this one.'), outcome: x?.outcome || t('Explain it out loud in 90 seconds') }; });
    const lessons = (purpose?: Purpose) => (pack?.topics ?? []).filter(x => (purpose ? x.purpose === purpose || (!x.purpose && pack!.purposes.includes(purpose)) : true));
    const about = (purpose: Purpose): Unit[] => {
      const why = t('For your goal: {purpose}.', { purpose: t(PURPOSE_INFO[purpose].name) }), ready = lessons(purpose).map(x => ({ topicId: x.id, title: x.title, why, outcome: x.outcome, own: x.purpose === purpose }));
      return [...ready.sort((a, b) => fits(b) - fits(a) || Number(b.own) - Number(a.own)).map(({ own: _, ...u }) => u), ...ready.length ? [] : PURPOSE_INFO[purpose].topics.map(([title, outcome]) => ({ topicId: '', title: t(title), why, outcome: t(outcome) }))];
    };
    // Somebody who starts from zero first needs what everybody needs, whatever the goal is.
    const purposes: Purpose[] = p.level === 'A1' && !p.purposes.includes('daily') ? ['daily', ...p.purposes] : p.purposes;
    const lists = purposes.length ? purposes.map(about) : pack ? [lessons().map(x => ({ topicId: x.id, title: x.title, why: t('Next in the list of ready-made lessons.'), outcome: x.outcome }))] : [about('daily')];
    const queues = lists.map(list => list.filter(u => !done(u)));
    while (units.length < 4 && queues.some(q => q.length)) for (const q of queues) { const u = q.shift(); if (u && units.length < 4 && !units.some(x => (u.topicId ? x.topicId === u.topicId : same(x.title, u.title)))) units.push(u); }
    return {
      summary: [t('One topic at a time, spoken a different way in every session.'), p.topics.length ? t('You start with the topics you picked.') : ''].filter(Boolean).join(' '),
      focus: [
        { name: t('Main point first'), why: t('Listeners follow you when the answer comes before the details.') },
        { name: t('Whole sentences'), why: t('Ready-made sentences come out faster than words you still have to join.') },
      ],
      units: units.length ? units.slice(0, 4) : about(purposes[0] ?? 'daily').slice(0, 4), // everything was done once: start over
    };
  };

  const finishedIn = (planId: string) => db.get<{ n: number }>('SELECT count(*) n FROM sessions WHERE plan_id = ? AND finished_at IS NOT NULL AND deleted_at IS NULL', planId)!.n;

  /**
   * The first way of speaking that is still missing in the newest topic. It looks at what was done instead of counting
   * sessions, so nothing shifts when the learner changes how many they want, or finishes the same one on two computers.
   */
  const place = (plan: Plan, pattern: Drill[]) => {
    const sessions = db.all<{ unit: number; drill: Drill }>('SELECT unit, drill FROM sessions WHERE plan_id = ? AND finished_at IS NOT NULL AND deleted_at IS NULL', plan.id);
    const done = (i: number) => [...plan.units[i]?.before ?? [], ...sessions.filter(s => s.unit === i).map(s => s.drill)];
    const open = (i: number) => (plan.units[i].left || done(i).includes('anchor') ? -1 : pattern.findIndex(d => !done(i).includes(d))); // "before and after" always closes a topic
    let unit = Math.max(0, ...sessions.map(s => s.unit));
    while (unit < plan.units.length && open(unit) < 0) unit++;
    return { unit, step: unit < plan.units.length ? open(unit) : 0, done };
  };

  const next = (): AppState['next'] => {
    const plan = current(), p = profile();
    if (!plan || !p) return null;
    const pattern = PATTERNS[p.sessionsPerUnit], { unit, step } = place(plan, pattern);
    if (unit >= plan.units.length) return null; // every unit finished: time for a new plan
    return { unit, step, steps: pattern.length, drill: pattern[step], topicId: plan.units[unit].topicId, title: plan.units[unit].title };
  };

  /** An unfinished session stays open until the study day ends. */
  const open = (): Session | null => {
    const r = db.get<Row>('SELECT * FROM sessions WHERE finished_at IS NULL AND deleted_at IS NULL AND started_at >= ? ORDER BY started_at DESC LIMIT 1', dayStart());
    return r && r.plan_id === current()?.id ? toSession(r) : null;
  };

  /**
   * Other topics from the next session on, in the same plan, so everything that is finished keeps counting. `first` is what comes
   * next, in this order. What was planned stays behind it, so nobody loses a topic because an AI forgot to name it. Only `without`
   * takes one out. When the topic in progress is not the first one any more, it is put aside: its sessions point to it by its place
   * in the list, so it stays there. When it comes again, now or in a month, it goes on where it stopped.
   */
  const change = (first: { topicId: string; title: string; why: string; outcome: string; notes: string }[], without: string[] = []) => {
    const plan = current()!, { unit: at, done } = place(plan, PATTERNS[profile()!.sessionsPerUnit]), { id, createdAt: _, ...body } = plan;
    const before = plan.units.slice(at), here = before[0] as PlanUnit | undefined, known = topics.list(), made: Topic[] = [], planned = (topicId: string) => before.find(x => x.topicId === topicId);
    const next = first.flatMap((u): PlanUnit[] => {
      const was = planned(u.topicId);
      if (was) return [was];
      if (!u.title.trim() && !known.some(x => x.id === u.topicId)) return []; // an id that the AI made up
      const topic = topicFor(u, [...known, ...made]);
      if (!known.includes(topic) && !made.includes(topic)) made.push(topic);
      return [planned(topic.id) ?? { topicId: topic.id, title: topic.title, why: u.why, outcome: u.outcome || topic.outcome }];
    });
    const wanted = [...next, ...before.filter(u => !without.includes(u.topicId))].filter((u, i, all) => all.findIndex(x => x.topicId === u.topicId) === i);
    if (wanted.map(u => u.topicId).join() === before.map(u => u.topicId).join()) return null;
    const leaves = !!here && wanted[0]?.topicId !== here.topicId, running = leaves ? open() : null;
    const aside = (topicId: string) => { const i = plan.units.findLastIndex((x, k) => k <= at && x.topicId === topicId); return i >= 0 && (plan.units[i].left || (i === at && leaves)) ? done(i) : []; };
    const after = wanted.map((u, i): PlanUnit => { const drills = aside(u.topicId); return drills.length ? { ...u, before: drills } : u; });
    if (running) db.patch('sessions', running.id, { deleted_at: Date.now() }); // it was about the topic that now has to wait
    const used = leaves && (!!running || done(at).length > (here.before?.length ?? 0)); // a session points to this place in the list
    db.patch('plans', id, { body: JSON.stringify({ ...body, units: [...plan.units.slice(0, at), ...(used ? [{ ...here, left: true }] : []), ...after] }) });
    return { before, after, made: made.map(x => x.id), running: running?.id ?? null };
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
  /** Somebody who changes the plan in the middle of a session can still finish it, and then it counts. */
  const finish = (id: string) => { db.patch('sessions', id, { finished_at: Date.now(), deleted_at: null }); };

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

  /** What the learner got wrong lately, for the agent. */
  const corrections = () => db.all<{ feedback: string }>('SELECT feedback FROM talks WHERE feedback IS NOT NULL AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 8')
    .flatMap(x => (JSON.parse(x.feedback).fixes as { said: string; better: string; kind: string }[]).slice(0, 2)).map(f => `- (${f.kind}) "${f.said}" -> "${f.better}"`).join('\n');
  /** Short text for the agent when it plans the next units. */
  const history = () => {
    const plan = current(), n = next(), fixes = corrections();
    if (!plan) return '';
    const names = (from: number, to?: number) => plan.units.slice(from, to).filter(u => !u.left).map(u => u.title).join(', ') || 'none', at = n?.unit ?? plan.units.length;
    return [`Units finished: ${names(0, at)}. Sessions finished: ${finishedIn(plan.id)}.`, n && `In progress: ${n.title}, ${n.step} of ${n.steps} sessions done. Planned before, but not started: ${names(at + 1)}.`, fixes && `Recent corrections:\n${fixes}`].filter(Boolean).join('\n');
  };

  return { profile, current, save, change, starter, next, open, start, finishBlock, finish, week, corrections, history };
}
export type PlanStore = ReturnType<typeof planStore>;
