// The chat with the learner's own AI. It answers questions, and it changes the plan the way a person asks for it: what comes next,
// how long a session is, what to practise every day. A change happens at once, and one button takes it back.
import { CHAT_ANSWERS, ChatAnswerSchema, type Chat, type ChatAnswer, type ChatAnswerName, type ChatChange, type ChatMessage, type Profile } from '../shared/schema.ts';
import type { CardStore } from './cards.ts';
import { uid, type DB } from './db.ts';
import type { PlanStore } from './plan.ts';
import { chatPrompt } from './prompts.ts';
import type { TopicStore } from './topics.ts';

const KEEP = 100, /** how much of the conversation the AI sees */ RECENT = 12, /** how many changes can be taken back, the newest one first */ STEPS = 10;
/** Everything that has to be put back. It holds what was there before and after, so nothing newer is ever overwritten. */
type Step = { message: string; at: number; plan?: { id: string; before: string; after: string }; answers: { name: ChatAnswerName; from: unknown; to: unknown }[]; cards: string[]; topics: string[]; running: string | null };
type Kept = { messages: ChatMessage[]; undo: Step[] };
type Stores = { topics: TopicStore; plans: PlanStore; cards: CardStore; /** saves the answers to the first questions */ remember: (p: Profile) => void };

export function chatStore(db: DB, { topics, plans, cards, remember }: Stores) {
  // On this computer only, like everything that somebody says to their AI and does not want to find in a shared folder.
  const kept = (): Kept => db.local.get<Kept>('chat') ?? { messages: [], undo: [] };
  const save = (k: Kept) => db.local.set('chat', { messages: k.messages.slice(-KEEP), undo: k.undo.slice(-STEPS) });
  const planBody = (id: string) => db.get<{ body: string }>('SELECT body FROM plans WHERE id = ?', id)?.body;

  /** The answers to the first questions, and one number from Settings. */
  const value = (name: ChatAnswerName) => (name === 'newPerDay' ? db.settings.get().newPerDay : plans.profile()![name]);
  const write = (all: { name: ChatAnswerName; value: unknown }[]) => {
    const { newPerDay, ...profile } = Object.fromEntries(all.map(a => [a.name, a.value])) as Partial<Profile> & { newPerDay?: number };
    if (Object.keys(profile).length) remember({ ...plans.profile()!, ...profile });
    if (newPerDay !== undefined) db.settings.set({ newPerDay });
  };

  /** Taking a plan back is only right while nobody did a session or changed it since then. */
  const open = (s: Step | undefined): s is Step => !!s && (!s.plan || (plans.current()?.id === s.plan.id && planBody(s.plan.id) === s.plan.after && !db.get('SELECT 1 FROM sessions WHERE plan_id = ? AND started_at >= ? AND deleted_at IS NULL', s.plan.id, s.at)));
  const read = (): Chat => { const { messages, undo } = kept(), last = undo.at(-1); return { messages, undo: open(last) ? last.message : null }; };
  /** The same habits in another order are no change. */
  const names = (focus: { name: string }[]) => focus.map(f => f.name).sort().join('|');
  /** Where the learner is. When this moved while the AI was thinking, its answer is about a plan that is gone. */
  const place = () => { const plan = plans.current(), session = plans.open(); return plan && JSON.stringify([plan, plans.next(), session?.id, session?.done]); };

  /** The topics from the next session on. */
  const coming = () => { const plan = plans.current()!; return plan.units.slice(plans.next()?.unit ?? plan.units.length); };

  /** The shape of an answer, with the checks that only this database can do. Then the AI gets a second try instead of a plan with a hole. */
  const schema = () => {
    const planned = coming().map(u => u.topicId), known = new Set([...planned, ...topics.list().map(x => x.id)]);
    return ChatAnswerSchema.superRefine((a, ctx) => {
      const wrong = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
      a.units.forEach((u, i) => { if (u.topicId && !u.title.trim() && !known.has(u.topicId)) wrong(['units', i, 'topicId'], `The app has no topic with the id "${u.topicId}". Use an id from the lists, or leave it empty and give the new topic a title.`); });
      a.remove.forEach((id, i) => { if (!planned.includes(id)) wrong(['remove', i], `No topic with the id "${id}" is planned from the next session on.`); else if (a.units.some(u => u.topicId === id)) wrong(['remove', i], `The topic "${id}" is in "units" too. It either comes or leaves.`); });
      if (a.remove.length && !a.units.length && planned.every(id => a.remove.includes(id))) wrong(['remove'], 'One topic has to stay. Put another one in "units", or ask the learner what comes instead.');
    });
  };

  const apply = (a: ChatAnswer, message: string) => {
    const at = Date.now(), plan = plans.current()!, before = planBody(plan.id)!, changes: ChatChange[] = [], step: Step = { message, at, answers: [], cards: [], topics: [], running: null };

    step.answers = a.answers.map(({ name, value: said }) => ({ name, from: value(name), to: CHAT_ANSWERS[name].parse(said) })).filter(x => x.to !== '' && x.to !== x.from);
    write(step.answers.map(x => ({ name: x.name, value: x.to })));
    changes.push(...step.answers.map(x => ({ what: x.name, from: String(x.from), to: String(x.to) })));

    const moved = a.units.length || a.remove.length ? plans.change(a.units, a.remove) : null;
    if (moved) {
      const ids = (units: { topicId: string }[], also: { topicId: string }[]) => units.map(u => u.topicId).filter(id => also.some(x => x.topicId === id)).join(' ');
      changes.push(...moved.after.filter(u => !moved.before.some(x => x.topicId === u.topicId)).map(u => ({ what: 'added' as const, to: u.title })), ...moved.before.filter(u => !moved.after.some(x => x.topicId === u.topicId)).map(u => ({ what: 'removed' as const, from: u.title })));
      if (ids(moved.before, moved.after) !== ids(moved.after, moved.before)) changes.push({ what: 'order' });
      step.topics = moved.made; step.running = moved.running;
    }
    if (a.focus.length && names(a.focus) !== names(plan.focus)) {
      db.patch('plans', plan.id, { body: JSON.stringify({ ...JSON.parse(planBody(plan.id)!), focus: a.focus }) });
      changes.push({ what: 'focus', to: a.focus.map(f => f.name).join(' · ') });
    }
    const after = planBody(plan.id)!;
    if (after !== before) step.plan = { id: plan.id, before, after };

    for (const p of a.cards) {
      const card = cards.fromPhrase(p, { source: 'agent' });
      if (card.createdAt >= at) { step.cards.push(card.id); changes.push({ what: 'card', to: card.back }); } // a sentence that was there already is no change
    }
    return { changes, step };
  };

  /** Keeps the question and the answer together, so a question that nobody answered is not in the chat. */
  const answer = (text: string, a: ChatAnswer): Chat => db.tx(() => {
    const k = kept(), id = uid(), { changes, step } = apply(a, id), at = Date.now();
    save({ messages: [...k.messages, { id: uid(), who: 'you', text, at }, { id, who: 'coach', text: a.say.trim(), at, ...(changes.length && { changes }) }], undo: changes.length ? [...k.undo, step] : k.undo });
    return read();
  });

  /** Puts everything back the way it was before the newest change, or does nothing when that would lose something newer. */
  const undo = (): Chat => db.tx(() => {
    const { messages, undo: steps } = kept(), step = steps.at(-1);
    if (!open(step)) return read();
    if (step.plan) db.patch('plans', step.plan.id, { body: step.plan.before });
    if (step.running) db.patch('sessions', step.running, { deleted_at: null });
    write(step.answers.filter(x => value(x.name) === x.to).map(x => ({ name: x.name, value: x.from })));
    for (const id of step.cards) cards.remove(id);
    for (const id of step.topics) if (!topics.get(id)?.lesson) topics.remove(id); // a lesson cost time and tokens, so its topic stays
    save({ messages: messages.map(m => (m.id === step.message ? { ...m, undone: true } : m)), undo: steps.slice(0, -1) });
    return read();
  });

  const prompt = (text: string) => {
    const p = plans.profile()!, plan = plans.current()!, next = plans.next(), ahead = coming(), inPlan = new Set(ahead.map(u => u.topicId));
    return chatPrompt(p, {
      done: plan.units.slice(0, plan.units.length - ahead.length).filter(u => !u.left).map(u => u.title), coming: ahead, step: next?.step ?? 0, steps: next?.steps ?? p.sessionsPerUnit,
      others: topics.list().filter(x => !inPlan.has(x.id)), focus: plan.focus.map(f => f.name), newPerDay: db.settings.get().newPerDay, corrections: plans.corrections(),
    }, kept().messages.slice(-RECENT), text);
  };
  return { read, prompt, schema, place, answer, undo, clear: () => save({ messages: [], undo: [] }) };
}
