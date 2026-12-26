// The ways of speaking about one topic. A unit walks through them, one per session.
import { later, t } from './i18n.ts';
import type { Block, Drill, Lesson, TalkTask } from './schema.ts';

/** These go through t() where they are shown. */
export const DRILL_INFO: Record<Drill, { name: string; how: string }> = {
  talk: { name: later('Explain it'), how: later('Say it in your own words, get corrections, then say the better version.') },
  respond: { name: later('React to it'), how: later('Listen first, then answer with your own opinion.') },
  roleplay: { name: later('Roleplay'), how: later('Have the conversation with your AI before you have it for real.') },
  '432': { name: later('Three rounds'), how: later('The same talk three times, each time with less time. Fluency comes from the repeats.') },
  write: { name: later('Write, then say'), how: later('Write a short message, fix it, then say it out loud.') },
  human: { name: later('Talk to a person'), how: later('Use the topic with a real person: a call, a class or an exchange.') },
  anchor: { name: later('Before and after'), how: later('Record the topic again without notes and listen to your progress.') },
};

export const BLOCK_INFO: Record<Block, { name: string; how: string }> = {
  recall: { name: later('Remember'), how: later('Say old sentences from memory.') },
  listen: { name: later('Listen'), how: later('Hear it done well and copy it.') },
  speak: { name: later('Speak'), how: later('Your own words, out loud.') },
  keep: { name: later('Keep'), how: later('Save the sentences you want to own.') },
};

/** The lesson speaks the language that the person learns, and our own words the one of the app. So each of them gets a line. */
export const talkFor = (drill: Drill, lesson: Lesson | null, title: string): TalkTask => {
  const base = lesson?.talk ?? { prompt: t('Somebody has never heard of this: {title}. Explain it in your own words.', { title }), points: [t('What it is'), t('Why it matters'), t('One example')], seconds: 90 };
  if (drill === 'anchor') return { prompt: `${base.prompt}\n${t('No notes this time. Then compare it with your first recording.')}`, points: [], seconds: 90 };
  if (drill === 'respond') return { prompt: t('React to what you just heard. Sum it up in two sentences, then say what you agree with and what you would do differently.'), points: [t('In short'), t('What I agree with'), t('What I would do')], seconds: 90 };
  if (drill === 'write') return { ...base, prompt: `${t('Write a short message about this, the way you would send it to somebody you know.')}\n${base.prompt}` };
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
