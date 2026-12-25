// The characters of a lesson. They only follow the lesson, they never change it: the words stay the same in every look.
import { useEffect, useMemo, useState } from 'react';
import type { Look } from '../../shared/schema.ts';
import { act, type Moment } from './acting.ts';
import { Cartoon } from './Cartoon.tsx';
import { loop } from './loop.ts';
import { personFor } from './people.ts';

type Theatre = typeof import('./Theatre.tsx').Theatre;
let Theatre: Theatre | null = null;
/** The 3D code is large, so it only comes when it is wanted. */
export const loadTheatre = () => import('./Theatre.tsx').then(m => { Theatre = m.Theatre; });

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = { look: Look; /** decides which colleague plays along */ name: string; moment: Omit<Moment, 'clock'>; /** for videos, where every picture has its own time. In the app the characters move by themselves. */ clock?: number };
export function Cast({ look, name, moment, clock }: Props) {
  const person = useMemo(() => personFor(name), [name]), live = clock === undefined, [now, setNow] = useState(0), [ready, setReady] = useState(!!Theatre), [flat, setFlat] = useState(false), solid = look === '3d' && !flat;
  const at = (time: number) => act({ ...moment, clock: time }), dark = moment.scene.kind === 'recap', { x, y, width, height } = at(0).room;
  useEffect(() => { if (solid && !ready) loadTheatre().then(() => setReady(true), () => setFlat(true)); }, [solid, ready]);
  // Breathing and blinking go on while the lesson is paused. People who asked for less motion only see the movements that explain something.
  useEffect(() => (live && !solid && !calm() ? loop(setNow) : undefined), [live, solid]);
  return (
    <>
      <div className="room" style={{ left: `${x}cqw`, top: `${y}cqw`, width: `${width}cqw`, height: `${height}cqw` }} />
      {!solid ? <Cartoon act={at(clock ?? now)} height={moment.height} person={person} dark={dark} />
        : ready && Theatre && <Theatre live={live} person={person} onLost={() => setFlat(true)} show={() => ({ act: at(clock ?? (calm() ? 0 : performance.now() / 1000)), height: moment.height, dark, warm: moment.scene.kind === 'quote' })} />}
    </>
  );
}
