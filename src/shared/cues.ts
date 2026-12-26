// When each item of a scene appears: at the moment the narrator mentions it.
import type { Scene } from './schema.ts';
import { wordsOf } from './text.ts';

export type Mark = { text: string; start: number; end: number };

const SMALL = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'is', 'are', 'it', 'you', 'your', 'one', 'with', 'what', 'say']);
const stem = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/(ing|ed|ers?|es|s)$/, '');
const bag = (text: string) => wordsOf(text).map(stem).filter(w => w.length > 1 && !SMALL.has(w));

/** Splits the narration into timed words, by letter count inside each sentence. */
function timed(marks: Mark[]) {
  return marks.flatMap(m => {
    const words = wordsOf(m.text), letters = words.reduce((n, w) => n + w.length + 1, 0);
    let at = m.start;
    return words.map(w => { const start = at; at += (w.length + 1) / letters * (m.end - m.start); return { word: stem(w), start }; });
  });
}

function column(items: string[], words: { word: string; start: number }[], from: number, to: number): number[] {
  const inside = words.filter(w => w.start >= from && w.start <= to);
  let after = -1;
  return items.map((item, i) => {
    const wanted = bag(item), even = from + (to - from) * (i + 0.35) / Math.max(1, items.length);
    // The place where most of its words are heard together, and at least half of them.
    let hit = -1, best = Math.ceil(wanted.length / 2) - 1;
    inside.forEach((w, j) => {
      if (j <= after || !wanted.includes(w.word)) return;
      const heard = wanted.filter(x => inside.slice(j, j + wanted.length + 5).some(y => y.word === x)).length;
      if (heard > best) { hit = j; best = heard; }
    });
    if (hit < 0) return even;
    after = hit;
    return Math.max(from, inside[hit].start - 0.15);
  }).reduce<number[]>((out, t) => [...out, Math.max(t, (out.at(-1) ?? from - 0.25) + 0.25)], []);
}

/** After a quote the narrator is silent, so the learner can say the sentence out loud. */
export const turnSeconds = (scene: Scene) => (scene.kind === 'quote' ? 2 + scene.heading.length / 11 : 0);

/** In a comparison: when the narrator leaves the left side for the right one. Found through sentences that name only one of them. */
function turnToRight(labels: string[], marks: Mark[]): number | null {
  const [left, right] = [bag(labels[0] ?? ''), bag(labels[1] ?? '')], only = (own: string[], other: string[]) => own.filter(w => !other.includes(w));
  const says = (m: Mark, words: string[]) => bag(m.text).some(w => words.includes(w)), l = only(left, right), r = only(right, left);
  const first = marks.findIndex(m => says(m, l) && !says(m, r)), then = marks.findIndex((m, i) => i > first && says(m, r) && !says(m, l));
  return first >= 0 && then >= 0 ? marks[then].start : null;
}

export type Cues = { items: number[]; right: number[]; /** seconds until the right side of a comparison is the topic */ split: number | null };
export function itemCues(scene: Scene, marks: Mark[]): Cues {
  const end = marks.at(-1)?.end ?? 6, words = timed(marks);
  if (scene.kind === 'title' || scene.kind === 'quote') return { items: scene.items.map((_, i) => 0.7 + i * 0.35), right: [], split: null };
  if (scene.kind !== 'compare') return { items: column(scene.items, words, 0.4, end), right: [], split: null };
  const split = turnToRight(scene.labels, marks);
  return { items: column(scene.items, words, 0.4, split ?? end * 0.55), right: column(scene.right, words, split ?? end * 0.3, end), split };
}
