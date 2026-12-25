// Text helpers shared by the server and the browser.

export const REPOSITORY = 'https://github.com/Guilhermennf/learnwithyouragent';

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const STOP = new Set('a an the and or but so to of in on at for from with by as is are was were be been am do does did has have had it its this that these those i you we they he she my your our their me us them not no if then than there here when what which who how why can could would should will may might just also very more most some any all into over about up out'.split(' '));

/** Speech recognizers write "I am" for "I'm" and "2" for "two", so both sides are reduced to the same form. */
function normalize(word: string): string[] {
  const w = word.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'-]/gu, '').replace(/^'+|'+$/g, '');
  if (!w) return [];
  const split = w === "can't" || w === 'cannot' ? 'can not' : w === "won't" ? 'will not'
    : w.replace(/n't$/, ' not').replace(/'re$/, ' are').replace(/'ve$/, ' have').replace(/'ll$/, ' will').replace(/^i'm$/, 'i am').replace(/^(it|that|there|here|what|where|who|how|he|she)'s$/, '$1 is').replace(/^let's$/, 'let us');
  return split.split(/[\s-]+/).map(p => (/^\d+$/.test(p) && NUMBERS[Number(p)]) || p.replace(/'/g, '')).filter(Boolean);
}

/** For each word of `a`, whether it appears in the longest common word sequence with `b`. */
function matched(a: string[], b: string[]): boolean[] {
  const w = b.length + 1, best = new Uint16Array((a.length + 1) * w), hit = Array<boolean>(a.length).fill(false);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { hit[i] = true; i++; j++; } else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++; else j++;
  }
  return hit;
}

export type HeardWord = { word: string; ok: boolean };

/** Which words of the target sentence were heard. This checks clarity, it is not a pronunciation grade. */
export function compareSpoken(target: string, heard: string): { words: HeardWord[]; score: number } {
  const shown = target.split(/\s+/).filter(Boolean), parts = shown.map(normalize), flat = parts.flat(), other = heard.split(/\s+/).flatMap(normalize);
  const hit = matched(flat, other), joined = other.join(''), squash = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), raw = new Set(heard.split(/\s+/).map(squash));
  let at = 0;
  const words = parts.map((p, i) => {
    const ok = !p.length || hit.slice(at, at + p.length).every(Boolean) || (p.join('').length >= 6 && joined.includes(p.join(''))) // "trade-offs" and "tradeoffs"
      || (/['’]/.test(shown[i]) && raw.has(squash(shown[i]))); // "let's" and "lets"
    at += p.length;
    return { word: shown[i], ok };
  });
  const counted = words.filter((_, i) => parts[i].length);
  return { words, score: counted.length ? counted.filter(w => w.ok).length / counted.length : 0 };
}

/** Builds the gapped hint from the sentence itself, using the words the agent chose to hide when they make sense. */
export function makeGap(text: string, suggestion = ''): string {
  const words = text.trim().split(/\s+/), plain = words.map(w => normalize(w).join(' '));
  const limit = Math.max(2, Math.min(5, Math.round(words.length * 0.4)));
  let hide = new Set<number>();
  if (suggestion.includes('__')) {
    const kept = matched(plain, suggestion.split(/\s+/).filter(w => !w.includes('__')).map(w => normalize(w).join(' ')));
    hide = new Set(plain.flatMap((p, i) => p && !kept[i] ? [i] : []));
  }
  if (hide.size < 1 || hide.size > limit) {
    const ranked = plain.map((p, i) => ({ i, size: STOP.has(p) ? 0 : p.length })).filter(x => x.size > 3).sort((a, b) => b.size - a.size);
    hide = new Set(ranked.slice(0, Math.max(1, Math.min(3, Math.round(words.length / 5)))).map(x => x.i));
  }
  return words.map((w, i) => hide.has(i) ? `____${w.match(/[^\p{L}\p{N}]+$/u)?.[0] ?? ''}` : w).join(' ');
}

export const sentences = (text: string): string[] =>
  [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)].map(s => s.segment.trim()).filter(Boolean);
