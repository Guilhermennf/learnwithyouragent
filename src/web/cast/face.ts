// The coach's face is a screen. What is on it is the same in every look, so both casts draw these few paths.
import type { Face } from './acting.ts';

export const GLOW = '#eaf0ff', SKY = '#84a9ff';
export type Line = { d: string; fill?: string; stroke?: string; width?: number };

export const round = (v: number) => Math.round(v * 100) / 100;

/** One line that opens: a smile when it is quiet, round for "o", wide for "e". */
export function mouthPath({ open, wide }: Face, size = 1, x = 0, y = 0) {
  const w = (1.8 + wide * 1.5 - open * 0.4) * size, top = (1.3 - open * 1.9) * size, low = (1.3 + open * 4.4) * size, side = 0.5 + open * 0.5, at = (dx: number, dy: number) => `${round(x + dx)} ${round(y + dy)}`;
  return `M${at(-w, 0)}C${at(-w * 0.5, top)} ${at(w * 0.5, top)} ${at(w, 0)}C${at(w * side, low)} ${at(-w * side, low)} ${at(-w, 0)}z`;
}

/** The middle of the head is at 0, 0. The screen reaches 9 to each side and 6 up and down. */
export function screenFace(face: Face): Line[] {
  const x = face.look.x * 1.7, y = face.look.y * 1.3 - 1.7, tall = 4 * (1 - 0.88 * face.blink), r = Math.min(1.2, tall / 2);
  const eye = (side: number) => face.happy > 0.5
    ? { d: `M${round(x + side * 3.8 - 1.5)} ${round(y + 0.8)}q1.5-2.6 3 0`, stroke: GLOW, width: 1.2 }
    : { d: `M${round(x + side * 3.8 - 1.2)} ${round(y - tall / 2 + r)}a1.2 ${round(r)} 0 0 1 2.4 0v${round(tall - 2 * r)}a1.2 ${round(r)} 0 0 1-2.4 0z`, fill: GLOW };
  return [eye(-1), eye(1), { d: mouthPath(face, 1, x, y + 4.3), fill: SKY, stroke: GLOW, width: 0.85 }];
}
