// The part the characters play at one moment of a lesson, as plain numbers. The cartoon and the 3D cast both follow it.
// The same moment always gives the same numbers, so a video can be drawn frame by frame.
import type { Cues, Mark } from '../../shared/cues.ts';
import { pictureFor, type Picture } from '../../shared/pictures.ts';
import type { Scene } from '../../shared/schema.ts';

/** Every place is in hundredths of the frame width, counted from the top left corner. */
export type Spot = { x: number; y: number };
export type Face = { /** mouth: 0 closed, 1 open */ open: number; /** mouth: 0 round, 1 wide */ wide: number; /** 1 is closed */ blink: number; /** -1 to 1 in both directions */ look: Spot; happy: number };
export type Hand = Spot & { shape: 'open' | 'point' | 'hold'; /** degrees */ turn: number };
export type Actor = Spot & { size: number; /** degrees, positive leans to the right */ tilt: number; face: Face };
export type Act = {
  room: Spot & { width: number; height: number };
  coach: Actor & { voice: number; listening: number };
  /** The hand on the left points at the words, the one on the right holds up the pictures. */
  hands: [Hand, Hand];
  card: (Spot & { size: number; picture: Picture; /** half turns, for the flip from one picture to the next */ flip: number; show: number }) | null;
  guest: (Actor & { raise: number }) | null;
  /** the colour of your voice on its way to the coach */
  waves: string;
};
export type Moment = { scene: Scene; cues: Cues; marks: Mark[]; /** seconds in this scene */ t: number; /** seconds that never stop, for breathing and blinking */ clock: number; turn: number | null; /** where the words are that the coach points at */ spots: Spot[]; height: number };

export const isTall = (height: number) => height >= 100;

/** Where everybody stands: next to the words, or above them on a phone. */
export function places(kind: Scene['kind'], height: number) {
  const tall = isTall(height), at = (x: number, y: number, size: number) => ({ x, y, size });
  if (kind === 'title') return tall
    ? { room: { x: 0, y: 0, width: 100, height: 46 }, coach: at(75, 22, 0.68), guest: at(34, 19.5, 0.96), card: at(0, 0, 0) }
    : { room: { x: 55, y: 0, width: 45, height }, coach: at(85.6, height * 0.5, 0.58), guest: at(70, height * 0.36, 0.98), card: at(0, 0, 0) };
  if (kind === 'quote') return tall
    ? { room: { x: 0, y: 0, width: 100, height: 44 }, coach: at(50, 19, 0.86), guest: null, card: at(0, 0, 0) }
    : { room: { x: 66, y: 0, width: 34, height }, coach: at(81.5, height * 0.46, 0.77), guest: null, card: at(0, 0, 0) };
  return tall
    ? { room: { x: 0, y: 0, width: 100, height: 40 }, coach: at(66, 19, 0.74), guest: null, card: at(32, 15.5, 19) }
    : { room: { x: 66, y: 0, width: 34, height }, coach: at(80.5, height * 0.505, 0.76), guest: null, card: at(90.5, height * 0.2, 13.5) };
}

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n)), mix = (a: number, b: number, p: number) => a + (b - a) * p;
const smooth = (p: number) => { const x = clamp(p); return x * x * (3 - 2 * x); };
/** Fades in at `from` and out at `to`. */
const during = (t: number, from: number, to: number, soft = 0.3) => smooth((t - from) / soft) * (1 - smooth((t - to) / soft));
const chance = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/** How a mouth looks for each letter. Good enough to believe, because the eye mostly checks when it closes. */
const MOUTH: Record<string, [open: number, wide: number]> = {};
for (const [letters, open, wide] of [['aàáâãä', 1, 0.6], ['eèéê', 0.62, 0.95], ['iyíì', 0.42, 1], ['oòóôõö', 0.82, 0.12], ['uwúùü', 0.46, 0], ['mbp', 0, 0.45], ['fv', 0.1, 0.7], [' -', 0.1, 0.5], ['.,;:!?', 0, 0.5]] as const) for (const l of letters) MOUTH[l] = [open, wide];

export function mouth(marks: Mark[], t: number) {
  const at = (time: number): [number, number] => {
    const m = marks.find(x => time >= x.start && time < x.end);
    if (!m) return [0, 0.5];
    const letter = m.text[Math.floor((time - m.start) / (m.end - m.start) * m.text.length)]?.toLowerCase() ?? ' ';
    return MOUTH[letter] ?? (/[a-z'’"“”]/.test(letter) ? [0.28, 0.62] : [0.2 + 0.6 * chance(letter.charCodeAt(0)), 0.5]);
  };
  const near = [-0.06, -0.03, 0, 0.03, 0.06].map(d => at(t + d));
  return { open: near.reduce((n, x) => n + x[0], 0) / 5, wide: near.reduce((n, x) => n + x[1], 0) / 5 };
}

export function blink(clock: number, who: number) {
  const every = 3.3, k = Math.floor(clock / every), since = clock - every * k - chance(k + who * 31) * (every - 0.4);
  return since > 0 && since < 0.2 ? 1 - Math.abs(since - 0.1) / 0.1 : 0;
}

/** Moves from stop to stop. Each move ends before the next one begins. */
function travel<T extends { at: number }>(stops: T[], t: number, seconds = 0.55) {
  const i = Math.max(0, stops.findLastIndex(s => t >= s.at)), to = stops[i], from = stops[i - 1] ?? to;
  return { from, to, p: smooth((t - to.at) / Math.min(seconds, Math.max(0.05, (stops[i + 1]?.at ?? Infinity) - to.at))) };
}

export function act({ scene, cues, marks, t, clock, turn, spots, height }: Moment): Act {
  const { room, coach, guest, card } = places(scene.kind, height), tall = isTall(height);
  const talking = marks.length ? during(t, marks[0].start - 0.1, marks.at(-1)!.end, 0.25) : 0, voice = mouth(marks, t), listening = turn === null ? 0 : smooth(turn * 8);
  const sway = Math.sin(clock * 1.7), beat = (Math.sin(clock * 4.1) * 0.6 + Math.sin(clock * 2.3 + 1) * 0.4) * talking, u = coach.size;

  // The pointing hand. A comparison has one stop for each side, everything else one for each item.
  const rest = { x: coach.x - 15.5 * u, y: coach.y + 20 * u }, compare = scene.kind === 'compare', points = !['title', 'quote'].includes(scene.kind);
  const times = !points ? [] : compare ? [cues.items[0] ?? 0.4, cues.split ?? cues.right[0] ?? 1e3] : cues.items;
  const way = travel([{ at: -1, ...rest, on: false }, ...times.flatMap((at, i) => (spots[i] ? [{ at: at - 0.3, x: spots[i].x + 1.4, y: spots[i].y - (compare ? 0.7 : 0), on: true }] : []))], t);
  const pointing = mix(+way.from.on, +way.to.on, way.p), arc = Math.sin(Math.PI * way.p) * Math.min(3, Math.hypot(way.to.x - way.from.x, way.to.y - way.from.y) * 0.12);
  const left: Hand = {
    x: mix(way.from.x, way.to.x, way.p) + mix(sway * 0.3, Math.max(0, Math.sin(clock * 5)) * 0.7 * during(t, way.to.at + 0.5, way.to.at + 1.8), pointing),
    y: mix(way.from.y, way.to.y, way.p) - arc + mix(sway * 0.35 - beat * 1.6, 0, pointing),
    shape: pointing > 0.5 ? 'point' : 'open', turn: pointing > 0.5 ? (1 - pointing) * -40 : -74 + beat * 16,
  };
  if (listening) Object.assign(left, { shape: listening > 0.4 ? 'open' : left.shape, x: mix(left.x, coach.x - 17.5 * u, listening), y: mix(left.y, coach.y + 1.5 * u, listening), turn: mix(left.turn, -20, listening) });

  // The pictures: one card, turned over whenever the narrator reaches an item with another picture.
  const pictures = points ? [...cues.items.map((at, i) => ({ at, picture: pictureFor(scene, i) })), ...cues.right.map((at, i) => ({ at, picture: pictureFor(scene, scene.items.length + i) }))].sort((a, b) => a.at - b.at) : [];
  const deck = travel([{ at: -1, picture: null as Picture | null }, ...pictures.filter((x, i) => x.picture !== (pictures[i - 1]?.picture ?? null))], t, 0.5);
  const show = mix(+!!deck.from.picture, +!!deck.to.picture, deck.p), both = deck.from.picture && deck.to.picture, picture = both && deck.p < 0.5 ? deck.from.picture : deck.to.picture ?? deck.from.picture;
  const shown = { x: card.x, y: card.y + (1 - show) * 6 + sway * 0.25, size: card.size };

  const hello = scene.kind === 'title' ? during(t, 0.2, 1.9) : 0; // a short wave at the start
  const free = { x: coach.x + (14.8 - 0.3 * hello) * u, y: coach.y + (20 - 13 * hello) * u + beat * 1.6 + sway * 0.35 }, held = { x: shown.x, y: shown.y + card.size * 0.56 };
  const right: Hand = { x: mix(free.x, held.x, show), y: mix(free.y, held.y, show), shape: show > 0.5 ? 'hold' : 'open', turn: show > 0.5 ? 0 : mix(74 + beat * 16, 14 + Math.sin(clock * 11) * 13, hello) };

  // The coach looks at you, and for a second at whatever is new. Then your eyes go there too.
  const towards = (to: Spot, from: Spot) => { const long = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / long, y: (to.y - from.y) / long }; };
  const glance = way.to.on ? during(t, way.to.at, way.to.at + 1.2) : guest ? during(t, 0.3, 2.4) : 0, aim = towards(way.to.on ? way.to : guest ?? coach, coach);
  const end = marks.at(-1)?.end ?? 0, cheer = scene.kind === 'recap' ? smooth((t - end + 0.8) / 0.4) : 0, nod = marks.reduce((n, m) => n + during(t, m.start - 0.05, m.start + 0.18, 0.18), 0);
  return {
    room, waves: scene.kind === 'quote' && !tall ? '#ffffff' : '#cc1027',
    coach: {
      x: coach.x, y: coach.y + sway * 0.5 + nod * 0.45 - cheer * Math.abs(Math.sin(clock * 6)) * 1.4, size: u,
      tilt: Math.sin(clock * 1.1) * 1.2 + beat * 1.6 - glance * 4 - listening * 7, voice: voice.open, listening,
      face: { ...voice, blink: blink(clock, 1), look: { x: aim.x * glance, y: aim.y * glance }, happy: Math.max(cheer, 0) },
    },
    hands: [left, right],
    card: picture && show > 0.02 ? { ...shown, picture, flip: both ? deck.p : 1, show } : null,
    guest: guest && {
      ...guest, tilt: Math.sin(clock * 0.9 + 2) * 0.9 - 2, raise: smooth((t - 0.15) / 0.6) + Math.sin(clock * 2.6) * 0.03,
      face: { open: 0, wide: 0.8, blink: blink(clock, 2), look: { x: tall ? 0 : -0.35 * during(t, 0, 2.6), y: tall ? 0.3 : 0 }, happy: 0 },
    },
  };
}
