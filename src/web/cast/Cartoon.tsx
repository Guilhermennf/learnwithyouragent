// The flat cast: plain SVG, drawn from the numbers in acting.ts.
import { memo } from 'react';
import type { Picture } from '../../shared/pictures.ts';
import type { Act, Actor, Hand } from './acting.ts';
import { ART, TONES } from './art.ts';
import { GLOW, mouthPath, round as n, screenFace, SKY } from './face.ts';
import type { Person } from './people.ts';

const BLUE = '#0a62ea', DEEP = '#0848b0', LIFT = '#3b8aff', INK = '#1c1c1e', VOICE = '#ff8a92';
const place = (a: { x: number; y: number; size: number }) => `translate(${n(a.x)} ${n(a.y)}) scale(${n(a.size)})`;

export function Cartoon({ act, height, person, dark }: { act: Act; height: number; person: Person; /** the words stand on a dark background */ dark: boolean }) {
  const { room, coach, guest, hands: [left, right], card } = act, u = coach.size;
  return (
    <svg className="cast" viewBox={`0 0 100 ${n(height)}`} aria-hidden="true">
      <clipPath id="room"><rect x={room.x} y={room.y} width={room.width} height={room.height} /></clipPath>
      <g clipPath="url(#room)">
        {guest && <Guest a={guest} raise={guest.raise} who={person} />}
        <Coach a={coach} voice={coach.voice} listening={coach.listening} />
        {card && <Card {...card} />}
        <HandShape hand={right} size={u} flip />
      </g>
      <HandShape hand={left} size={u} skin={dark && left.shape === 'point' ? LIGHT_GLOVE : GLOVE} />
      {coach.listening > 0 && <Waves x={left.x - 5 * u} y={left.y - 1.5 * u} size={u} on={coach.listening} color={act.waves} />}
    </svg>
  );
}

/* ---------- the coach ---------- */

export function Coach({ a, voice, listening }: { a: Actor; voice: number; listening: number }) {
  return (
    <g transform={place(a)}>
      <ellipse cx="0" cy="34" rx="9.5" ry="1.6" fill={INK} opacity="0.14" />
      <g transform={`rotate(${n(a.tilt * 0.35)} 0 20)`}>
        <path d="M-3 9C-10 9-12.6 14-12 20C-11.4 26.5-7 30.8 0 30.8C7 30.8 11.4 26.5 12 20C12.6 14 10 9 3 9z" fill={BLUE} />
        <path d="M3 9C10 9 12.6 14 12 20C11.4 26.5 7 30.8 0 30.8C7.5 27 9 16 3 9z" fill={DEEP} opacity="0.7" />
        <rect x="-6.5" y="16" width={n(6 + voice * 4)} height="2.7" rx="1.35" fill={GLOW} />
        <rect x="-3.2" y="20.3" width={n(9 - 3 * (1 - listening))} height="2.7" rx="1.35" fill={VOICE} />
      </g>
      <g transform={`rotate(${n(a.tilt)} 0 8)`}>
        <rect x="-3.4" y="7" width="6.8" height="4.2" fill={DEEP} />
        <path d="M-11.8-1C-12-16 12-16 11.8-1" fill="none" stroke={INK} strokeWidth="1.7" />
        <rect x="-11.3" y="-9.2" width="22.6" height="18" rx="7.8" fill={BLUE} />
        <path d="M3.5-9.2A7.8 7.8 0 0 1 11.3-1.4V1A7.8 7.8 0 0 1 3.5 8.8H0C7 7 9.5 2 9.5-2.5C9.5-6 7-8.5 3.5-9.2z" fill={DEEP} opacity="0.7" />
        <rect x="-14.3" y="-5.2" width="4.3" height="10" rx="2.15" fill={INK} /><rect x="10" y="-5.2" width="4.3" height="10" rx="2.15" fill={INK} />
        <path d="M-12.4 4C-12.6 9.4-9.4 10.6-6.6 10.2" fill="none" stroke={INK} strokeWidth="1.1" strokeLinecap="round" /><rect x="-7.6" y="8.9" width="4" height="2.5" rx="1.25" fill={INK} />
        <rect x="-9" y="-6.5" width="18" height="12.6" rx="5.4" fill={INK} />
        {screenFace(a.face).map((l, i) => <path key={i} d={l.d} fill={l.fill ?? 'none'} stroke={l.stroke} strokeWidth={l.width} strokeLinecap="round" strokeLinejoin="round" />)}
      </g>
    </g>
  );
}

/* ---------- hands ---------- */

type Skin = { main: string; front: string; cuff: string };
const GLOVE: Skin = { main: BLUE, front: LIFT, cuff: SKY }, LIGHT_GLOVE: Skin = { main: '#5c9fff', front: SKY, cuff: GLOW };

function HandShape({ hand, size, flip, skin = GLOVE }: { hand: Hand; size: number; flip?: boolean; skin?: Skin }) {
  return <g transform={`translate(${n(hand.x)} ${n(hand.y)}) scale(${n(flip ? -size : size)} ${n(size)}) rotate(${n(flip ? -hand.turn : hand.turn)})`}>{hand.shape === 'point' ? <Pointing skin={skin} /> : hand.shape === 'hold' ? <Holding skin={skin} /> : <Open skin={skin} />}</g>;
}

/** The finger tip is at 0, 0 and the hand is to its right. */
const Pointing = memo(({ skin }: { skin: Skin }) => (
  <g>
    <rect x="12.6" y="-2.7" width="3" height="7.2" rx="1.4" fill={skin.cuff} />
    <rect x="0" y="-1.45" width="10" height="2.9" rx="1.45" fill={skin.main} />
    <rect x="5.6" y="-3" width="8.2" height="8" rx="3.2" fill={skin.main} />
    <rect x="5" y="1.1" width="5.2" height="2.3" rx="1.15" fill={skin.front} /><rect x="5.5" y="3.2" width="4.8" height="2.2" rx="1.1" fill={skin.front} />
    <rect x="5.4" y="-4.5" width="6" height="2.7" rx="1.35" fill={skin.front} transform="rotate(-14 11 -3)" />
  </g>
));
/** Seen from the palm. 0, 0 is its middle. */
const Open = memo(({ skin }: { skin: Skin }) => (
  <g>
    <rect x="-3" y="4.4" width="6" height="2.8" rx="1.3" fill={skin.cuff} />
    <g fill={skin.main}>
      {[[-2.6, -1.2, 5.2, -17], [-0.9, -1.8, 6.2, -5], [0.9, -1.8, 6, 6], [2.6, -1.2, 4.9, 18]].map(([x, y, long, turn]) => <rect key={x} x={x - 0.95} y={y - long} width="1.9" height={long + 1.5} rx="0.95" transform={`rotate(${turn} ${x} ${y})`} />)}
      <rect x="1.9" y="-3.6" width="2.1" height="6.4" rx="1.05" transform="rotate(58 3 1.5)" />
      <rect x="-3.7" y="-2.8" width="7.4" height="8" rx="3.1" />
    </g>
    <ellipse cx="0.2" cy="1.5" rx="2" ry="1.7" fill={skin.front} />
  </g>
));
/** Fingers in front of the lower edge of a card. */
const Holding = memo(({ skin }: { skin: Skin }) => (
  <g>
    <rect x="-3" y="5.2" width="6" height="2.8" rx="1.3" fill={skin.cuff} />
    <rect x="-3.9" y="-1" width="7.8" height="7" rx="3" fill={skin.main} />
    {[-2.9, -0.95, 1, 2.95].map(x => <rect key={x} x={x - 0.85} y="-3.2" width="1.75" height="5" rx="0.87" fill={skin.front} />)}
  </g>
));

/* ---------- the pictures ---------- */

function Card({ x, y, size, picture, flip, show }: NonNullable<Act['card']>) {
  const across = flip < 1 ? Math.max(0.03, Math.abs(Math.cos(Math.PI * flip))) : 1;
  return (
    <g transform={`translate(${n(x)} ${n(y)}) scale(${n(size / 24 * show * across)} ${n(size / 24 * show)}) rotate(4)`}>
      <rect x="-12" y="-11" width="24" height="24" rx="3.6" fill={INK} opacity="0.14" />
      <rect x="-12" y="-12" width="24" height="24" rx="3.6" fill="#fff" />
      <Drawing name={picture} />
    </g>
  );
}
const Drawing = memo(({ name }: { name: Picture }) => <g transform="translate(-8.6 -8.6) scale(0.717)">{ART[name].map(([tone, d], i) => <path key={i} d={d} fill={TONES[tone]} />)}</g>);

/** Your voice, on its way to the coach. */
const Waves = ({ x, y, size, on, color }: { x: number; y: number; size: number; on: number; color: string }) => (
  <g transform={`translate(${n(x)} ${n(y)}) scale(${n(size)})`} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" opacity={n(on)}><path d="M-.5-3.5Q-2.5 0-.5 3.5" /><path d="M-3.7-5.5Q-6.8 0-3.7 5.5" /></g>
);

/* ---------- the colleague ---------- */

export function Guest({ a, raise, who }: { a: Actor; raise: number; who: Person }) {
  const hand: Hand = { x: -8.6 - 0.5 * raise, y: 44 - 18 * raise, shape: 'open', turn: -10 }, skin: Skin = { main: who.skin, front: who.shade, cuff: who.trim }, long = who.cut === 'bob' || who.cut === 'waves';
  return (
    <g transform={place(a)}>
      <g transform={`rotate(${n(a.tilt * 0.4)} 0 40)`}>
        <path d="M-17 60V27C-17 18.5-12 15.5-4.5 13.8H4.5C12 15.5 17 18.5 17 27V60z" fill={who.wear} />
        <path d="M17 60V27C17 18.5 12 15.5 4.5 13.8C10 20 11.5 34 10.5 60z" fill={INK} opacity="0.13" />
        <path d="M-6.6 13.4C-4.5 19 4.5 19 6.6 13.4L4 12.5H-4z" fill={who.trim} />
      </g>
      <g transform={`rotate(${n(a.tilt)} 0 12)`}>
        {who.cut === 'bun' && <circle cx="0.5" cy="-14.5" r="4.8" fill={who.hair} />}
        {who.cut === 'bob' && <path d="M-9.8 8.5C-11.5-4-10-14.3 0-14.5C10-14.3 11.5-4 9.8 8.5C9 11 5.5 10.5 5 8H-5C-5.5 10.5-9 11-9.8 8.5z" fill={who.hair} />}
        {who.cut === 'waves' && <path d="M-9 12C-13 9-10.5 5-11.5 1C-13-5-9.5-14.3 0-14.5C9.5-14.3 13-5 11.5 1C10.5 5 13 9 9 12C6 13.5 4.5 11 5 8H-5C-4.5 11-6 13.5-9 12z" fill={who.hair} />}
        <path d="M-3.6 7H3.6V13.8C3.6 16.8-3.6 16.8-3.6 13.8z" fill={who.shade} />
        {!long && <><ellipse cx="-7.9" cy="0.2" rx="1.6" ry="2.2" fill={who.shade} /><ellipse cx="7.9" cy="0.2" rx="1.6" ry="2.2" fill={who.shade} /></>}
        <path d="M-7.8-2.5C-7.8-9-4.2-11.8 0-11.8S7.8-9 7.8-2.5C7.8 2.5 7 5.5 4.7 8.2C2.7 10.5-2.7 10.5-4.7 8.2C-7 5.5-7.8 2.5-7.8-2.5z" fill={who.skin} />
        {who.beard && <path d="M-7.8-.5C-7.7 5-6.4 11.2 0 11.5C6.4 11.2 7.7 5 7.8-.5C7 1.8 5.8 2.9 3.9 2.9C2 2.5-2 2.5-3.9 2.9C-5.8 2.9-7 1.8-7.8-.5z" fill={who.hair} />}
        <g transform={`translate(${n(a.face.look.x * 2)} ${n(a.face.look.y * 1.5)})`}>
          <g fill={INK}><ellipse cx="-3.2" cy="-1" rx="0.95" ry={n(1.3 * (1 - 0.88 * a.face.blink))} /><ellipse cx="3.2" cy="-1" rx="0.95" ry={n(1.3 * (1 - 0.88 * a.face.blink))} /></g>
          <g fill="none" stroke={who.cut === 'short' && who.glasses ? who.shade : who.hair} strokeWidth="0.9" strokeLinecap="round"><path d={`M-4.8 ${n(-3.7 - raise * 0.6)}Q-3.3 ${n(-4.8 - raise * 0.8)}-1.9 ${n(-4 - raise * 0.6)}`} /><path d={`M1.9 ${n(-4 - raise * 0.6)}Q3.3 ${n(-4.8 - raise * 0.8)} 4.8 ${n(-3.7 - raise * 0.6)}`} /></g>
          <path d="M.3.3Q1.5 2.3-.2 2.7" fill="none" stroke={who.shade} strokeWidth="0.8" strokeLinecap="round" />
          {who.glasses && <g fill="none" stroke={INK} strokeWidth="0.7"><circle cx="-3.2" cy="-0.9" r="2.5" /><circle cx="3.2" cy="-0.9" r="2.5" /><path d="M-.7-.9H.7" /></g>}
          <path d={mouthPath(a.face, 0.75, 0, 5.4)} fill="#8c3b2f" stroke={who.beard ? '#f3d9cd' : '#6b2a20'} strokeWidth="0.64" strokeLinejoin="round" />
        </g>
        {(who.cut === 'bun') && <path d="M-8.3-1C-9.5-9.8-5.5-13.8 0-13.8S9.5-9.8 8.3-1C7.8-4.5 6.5-6.5 4.5-7.8C1.5-6.4-3-6.2-5.3-7.6C-6.8-6-7.8-4-8.3-1z" fill={who.hair} />}
        {who.cut === 'short' && <path d="M-8.2-1.5C-9.6-9-6.6-14.4-.6-14.4C6-15 9.7-10 8.2-1.5C7.7-4 7.2-5.8 6-7.3C2.8-6.9-1.6-7.1-4.4-8.7C-5.8-7.4-7.5-4.8-8.2-1.5z" fill={who.hair} />}
        {long && <path d="M-8.3 1C-9.4-8.4-5.8-13 0-13S9.4-8.4 8.3 1C7.3-5 5-7.9 1.2-9C-1.6-6.6-6.8-5-8.3 1z" fill={who.hair} />}
      </g>
      <path d={`M-13.5 23.5Q${n(-24.5 + 2 * (1 - raise))} ${n(38 + 6 * (1 - raise))} ${n(hand.x)} ${n(hand.y + 6.5)}`} fill="none" stroke={who.wear} strokeWidth="6.4" strokeLinecap="round" />
      <HandShape hand={hand} size={0.92} skin={skin} />
    </g>
  );
}
