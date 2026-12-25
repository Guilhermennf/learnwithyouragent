// The spoken words in short pieces: written under the picture, and as a caption file for the website.
import type { Track, Word } from './voice.ts';

const OPENERS = new Set(['and', 'into', 'with', 'in', 'or', 'that', 'until', 'on', 'after']);
export type Phrase = { id: string; text: string; start: number; end: number };

const say = (words: Word[]) => words.map(w => w.text).join(' ');
/** A long sentence is cut near its middle, best in front of a word that opens a new thought. */
function pieces(words: Word[], longest: number): Word[][] {
  if (say(words).length <= longest) return [words];
  const cost = (i: number) => Math.abs(say(words.slice(0, i)).length - say(words.slice(i)).length) - (OPENERS.has(words[i].text) || /[,.?]$/.test(words[i - 1].text) ? 30 : 0);
  const cut = words.map((_, i) => i).slice(2, -1).sort((a, b) => cost(a) - cost(b))[0];
  return [...pieces(words.slice(0, cut), longest), ...pieces(words.slice(cut), longest)];
}

export function phrases(track: Track, longest = 48): Phrase[] {
  return track.lines.flatMap((l, n) => {
    const sentences = l.words.reduce<Word[][]>((all, w) => { const last = all.at(-1); if (!last || /[.?]$/.test(last.at(-1)!.text)) all.push([w]); else last.push(w); return all; }, []);
    const own = sentences.flatMap(s => pieces(s, longest)), next = track.lines[n + 1]?.start ?? track.seconds;
    // A piece stays until the next one, and a moment longer at the end of a line.
    return own.map((words, i) => ({ id: l.id, text: say(words), start: Math.max(0, words[0].start - 0.06), end: own[i + 1] ? own[i + 1][0].start - 0.06 : Math.min(l.end + 0.5, Math.max(l.end, next - 0.1)) }));
  });
}

const stamp = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(3).padStart(6, '0')}`;
export const captionFile = (track: Track) => `WEBVTT\n\n${phrases(track).map(p => `${stamp(p.start)} --> ${stamp(p.end)}\n${p.text}\n`).join('\n')}`;
