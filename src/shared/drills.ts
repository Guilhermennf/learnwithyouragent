// The ways of speaking about one topic. A unit walks through them, one per session.
import type { Block, Drill, Lesson, TalkTask } from './schema.ts';

export const DRILL_INFO: Record<Drill, { name: string; short: string; how: string }> = {
  talk: { name: 'Explain it', short: 'Explain', how: 'Say it in your own words, get corrections, then shadow the better version.' },
  respond: { name: 'React to it', short: 'React', how: 'Listen first, then answer with your own opinion.' },
  roleplay: { name: 'Roleplay', short: 'Roleplay', how: 'Have the conversation with your agent before you have it for real.' },
  '432': { name: '4-3-2', short: '4-3-2', how: 'The same talk three times, each time with less time. Fluency comes from the repeats.' },
  write: { name: 'Write, then say', short: 'Write', how: 'Write a short message, fix it, then say it out loud.' },
  human: { name: 'Talk to a person', short: 'Person', how: 'Use the topic with a real person: a call, a class or an exchange.' },
  anchor: { name: 'Before and after', short: 'Compare', how: 'Record the topic again without notes and listen to your progress.' },
};

export const BLOCK_INFO: Record<Block, { name: string; how: string }> = {
  recall: { name: 'Recall', how: 'Say old sentences from memory' },
  listen: { name: 'Listen', how: 'Hear it done well and copy it' },
  speak: { name: 'Speak', how: 'Your own words, out loud' },
  keep: { name: 'Keep', how: 'Save the sentences you want to own' },
};

export const talkFor = (drill: Drill, lesson: Lesson | null, title: string): TalkTask => {
  const base = lesson?.talk ?? { prompt: `A colleague has never heard of this: ${title}. Explain it in your own words.`, points: ['What it is', 'Why it matters', 'One example'], seconds: 90 };
  if (drill === 'anchor') return { prompt: `${base.prompt} No notes this time. Then compare it with your first recording.`, points: [], seconds: 90 };
  if (drill === 'respond') return { prompt: `React to what you just heard. Sum it up in two sentences, then say what you agree with and what you would do differently.`, points: ['In short', 'I agree that', 'I would'], seconds: 90 };
  if (drill === 'write') return { ...base, prompt: `Write a short message about this, the way you would post it to your team. ${base.prompt}` };
  return base;
};

/** The same talk with less time each round. */
export const roundSeconds = (short: boolean) => (short ? [90, 60, 45] : [240, 180, 120]);

/** 30 minutes = 3 cards, 10 listening, 14 speaking, 3 keeping new sentences. The rest scales from there. With no cards yet, their time goes to speaking. */
export function blockMinutes(total: number, short: boolean, cards = true): Record<Block, number> {
  if (short) return cards ? { recall: 2, listen: 3, speak: 4, keep: 1 } : { recall: 0, listen: 3, speak: 6, keep: 1 };
  const recall = cards ? Math.max(1, Math.round(total * 0.1)) : 0, listen = Math.round(total / 3), keep = Math.max(1, Math.round(total * 0.1));
  return { recall, listen, keep, speak: total - recall - listen - keep };
}
