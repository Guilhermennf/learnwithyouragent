// The film. Every picture depends only on the time, so it can be drawn frame by frame, like the lessons of the app.
// What you see are parts of the app itself: its people, its coach, its recorder, its bubbles, its colours. `npm run demo` makes the files.
import '@fontsource-variable/inter/opsz.css';
import '../src/web/styles/base.css';
import '../src/web/styles/app.css';
import './film.css';
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Mark } from '../src/shared/cues.ts';
import { blink, mouth } from '../src/web/cast/acting.ts';
import { Coach, Guest } from '../src/web/cast/Cartoon.tsx';
import { PEOPLE } from '../src/web/cast/people.ts';
import { clock, Icon, Logo } from '../src/web/components/ui.tsx';
import desk from './screens/desk.webp';
import phone from './screens/phone.webp';
import { RIGHT, TEXT, WRONG, type Language } from './script.ts';
import type { Sound, Track } from './voice.ts';

export type Shape = 'tall' | 'wide';
declare global { interface Window { demo: { start: (track: Track, shape: Shape, language: Language) => Promise<Sound[]>; draw: (t: number) => boolean; picture: (name: 'readme' | 'link') => void } } }

/* ---------- the clock ---------- */

let track: Track = { lines: [], seconds: 0 }, tall = true, text = TEXT.en, SIZE: Record<string, number> = {};
const line = (id: string) => { const l = track.lines.find(x => x.id === id); if (!l) throw new Error(`The script has no line "${id}"`); return l; };
const when = (id: string) => line(id).start, until = (id: string) => line(id).end;
const loud = (id: string, t: number) => { const l = line(id); return l.loud[Math.floor((t - l.start) * 30)] ?? 0; };

/** The turns of the story. Everything on screen starts from one of these. */
const turn = () => until('ask') + 0.12, opens = () => when('built') - 0.12, press = () => when('wrong') - 0.32, sent = () => when('fixed') - 0.1, again = () => when('right') - 0.5, keep = () => when('card') - 0.15, over = () => when('end') - 0.3;

/* ---------- movement ---------- */

const r = (n: number) => Math.round(n * 100) / 100, clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n)), mix = (a: number, b: number, p: number) => a + (b - a) * p;
const part = (t: number, from: number, seconds: number) => clamp((t - from) / seconds);
/** Three ways to move: things arrive and settle, things leave faster and faster, and a change of shape does both. */
const arrive = (t: number, from: number, seconds = 0.55) => 1 - (1 - part(t, from, seconds)) ** 4;
const leave = (t: number, from: number, seconds = 0.35) => part(t, from, seconds) ** 2.6;
const travel = (t: number, from: number, seconds = 0.55) => { const p = part(t, from, seconds); return p < 0.5 ? 8 * p ** 4 : 1 - (2 - 2 * p) ** 4 / 2; };
/** Lands a little too far and comes back. */
const land = (t: number, from: number, seconds = 0.4) => { const p = part(t, from, seconds) - 1; return 1 + 2.5 * p ** 3 + 1.5 * p ** 2; };

type Box = { x: number; y: number; w: number; h: number };
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const between = (a: Box, b: Box, p: number) => box(mix(a.x, b.x, p), mix(a.y, b.y, p), mix(a.w, b.w, p), mix(a.h, b.h, p));
const at = (b: Box, more: CSSProperties = {}): CSSProperties => ({ left: r(b.x), top: r(b.y), width: r(b.w), height: r(b.h), ...more });
const move = (x: number, y: number, scale = 1, turned = 0) => `translate(${r(x)}px, ${r(y)}px) scale(${Math.round(scale * 1e4) / 1e4}) rotate(${r(turned)}deg)`;

/* ---------- the written lines ---------- */

/** Cuts a line into words, each with its colour. */
const pieces = (s: string) => [...s.matchAll(/\*([^*]+)\*|_([^_]+)_|([^*_]+)/g)].flatMap(([, red, blue, plain]) => (red ?? blue ?? plain).trim().split(/\s+/).map(word => ({ word, tone: red ? 'red' : blue ? 'blue' : undefined })));
const plain = (s: string) => s.replace(/[*_]/g, '');

/** The words come one after the other and leave together. `then` is the wait before the second row. */
function Say({ t, from, to, say, then = 0.08 }: { t: number; from: number; to: number; say: string; then?: number }) {
  if (t < from || t >= to + 0.12) return null;
  const out = part(t, to, 0.12);
  let n = 0;
  return (
    <p className="say" style={{ fontSize: SIZE[say], opacity: r(1 - out), filter: out ? `blur(${r(out * 10)}px)` : undefined }}>
      {say.split('|').map((row, i) => <span key={i}>{pieces(row).map(({ word, tone }, k) => { const p = part(t, from + i * then + n++ * 0.055, 0.13); return <Fragment key={k}><b className={tone} style={p < 1 ? { opacity: r(p), filter: `blur(${r((1 - p) * 10)}px)` } : undefined}>{word}</b> </Fragment>; })}</span>)}
    </p>
  );
}

/* ---------- your voice ---------- */

const STEP = 1 / 15;
/** Your voice as red bars, like in the recorder of the app. The newest bar is on the right. Silence is a row of dots. */
function Wave({ at: b, t, level, step = 19 }: { at: Box; t: number; level: (time: number) => number; step?: number }) {
  const room = Math.max(1, Math.floor(b.w / step)), dot = step * 0.56, now = Math.floor(t / STEP + 0.001);
  let d = '';
  for (let i = 0; i < room; i++) { const high = Math.max(0, Math.min(1, level((now - (room - 1 - i)) * STEP)) ** 0.75 * b.h - dot); d += `M${r((i + 0.5) * step)} ${r((b.h - high) / 2)}v${r(high + 0.01)}`; }
  return <svg className="wave" style={at(b)} viewBox={`0 0 ${r(b.w)} ${r(b.h)}`} preserveAspectRatio="none"><path d={d} strokeWidth={r(dot)} /></svg>;
}

/** Words that appear when they are said. The ones in `good` turn blue as soon as they are out. */
const Words = ({ id, t, good = [] }: { id: string; t: number; good?: string[] }) => <>{line(id).words.map((w, i) => <Fragment key={i}><span className={good.includes(w.text) && t > w.end - 0.05 ? 'good' : undefined} style={{ opacity: t >= w.start - 0.04 ? 1 : 0 }}>{w.text}</span> </Fragment>)}</>;
/** The words that changed. */
const Marked = ({ say, words, tone }: { say: string; words: string[]; tone: string }) => <>{say.split(' ').map((w, i) => <Fragment key={i}><span className={words.includes(w) ? tone : undefined}>{w}</span> </Fragment>)}</>;

/* ---------- a meeting ---------- */

/** Everything happens on a stage of 960 points. The tall film has more room below. */
const deep = () => (tall ? 980 : 820), front = () => box(0, 0, 960, deep()), yours = () => box(0, 324, 960, deep() - 324);
const SEATS = [box(0, 0, 304, 300), box(328, 0, 304, 300), box(656, 0, 304, 300)];
const TEAM = [{ name: 'Maya', back: '#dde7e3', who: PEOPLE[0], x: 0.6 }, { name: 'Leo', back: '#efe6d7', who: PEOPLE[1], x: 0 }, { name: 'Tom', back: '#e2e2ea', who: PEOPLE[3], x: -0.6 }];

function Colleague({ index, t, at: b }: { index: number; t: number; at: Box }) {
  const { who, x } = TEAM[index], high = 47, wide = high * b.w / b.h, ask = line('ask'), marks: Mark[] = ask.words.map(w => ({ text: w.text, start: w.start, end: w.end })), speaks = !index && t >= ask.start && t < ask.end, stare = arrive(t, turn() + 0.1 + index * 0.05, 0.4);
  return (
    <svg viewBox={`${r(-wide / 2)} -20.5 ${r(wide)} ${high}`} width="100%" height="100%">
      <Guest who={who} raise={0} a={{ x: 0, y: 0, size: 1, tilt: Math.sin(t * (0.9 + index * 0.13) + index * 2) * 1.1 + (speaks ? Math.sin(t * 3.4) * 1.6 : 0) + stare * x * 5, face: { ...(speaks ? mouth(marks, t) : { open: 0, wide: 0.55 }), blink: blink(t, index + 4), look: { x: r(x * stare), y: r(stare) }, happy: 0 } }} />
    </svg>
  );
}

/** First somebody asks. Then everybody looks at you. */
function Meeting({ t }: { t: number }) {
  const small = travel(t, turn(), 0.5), asks = t >= when('ask') - 0.05 && t < until('ask') + 0.1, said = line('ask');
  return <>{TEAM.map((p, i) => {
    const b = i ? SEATS[i] : between(front(), SEATS[0], small);
    return (
      <div key={p.name} className="tile" data-on={!i && asks} style={at(b, { background: p.back, transform: i ? move((1 - arrive(t, turn() + 0.05 + i * 0.07)) * 900, 0) : undefined })}>
        <Colleague index={i} t={t} at={b} />
        {!i && small < 0.4 && <p className="subtitle" style={{ opacity: r(1 - small * 2.5) }}>{said.words.map((w, k) => <span key={k} style={{ opacity: t >= w.start - 0.1 ? 1 : 0.45 }}>{w.text} </span>)}</p>}
        <b className="name" style={{ opacity: i ? 1 : r(part(small, 0.6, 0.3)) }}>{p.name}</b>
      </div>
    );
  })}</>;
}

/* ---------- your side: a tile, then the app, then what you said ---------- */

const said = () => (tall ? box(100, 20, 860, 278) : box(150, 20, 810, 268)), better = () => (tall ? box(0, 328, 880, 278) : box(150, 320, 810, 268));
function Yours({ t }: { t: number }) {
  const open = travel(t, opens(), 0.6), send = travel(t, sent(), 0.5), b = between(between(yours(), front(), open), said(), send), on = t > press(), inside = part(t, opens() + 0.34, 0.2) * (1 - part(t, sent() + 0.04, 0.14)), white = open * (1 - send);
  return (
    <div className="yours" data-on={open === 0} style={at(b, { background: `color-mix(in oklab, var(--voice-soft), var(--surface) ${r(white * 100)}%)`, borderRadius: [1, 1, 0, 1].map(k => `${r(mix(mix(30, 44, open), k ? 56 : 16, send))}px`).join(' '), boxShadow: open ? `0 ${r(24 * white)}px ${r(70 * white)}px rgb(0 0 0 / ${r(0.12 * white)})` : undefined, transform: move(leave(t, again(), 0.32) * 1200, (1 - arrive(t, turn() + 0.04)) * 1100) })}>
      <b className="name" style={{ opacity: r(1 - part(t, opens(), 0.12)) }}><Icon name="mic" size={24} />{text.you}</b>
      {inside > 0 && (
        <div className="app" style={{ opacity: r(inside) }}>
          <p className="app-bar"><i /><i /><i /><b>Learn With Your Agent</b></p>
          <p className="app-task">What are you working on?</p>
          <p className="app-time mono">{clock(on ? (Math.min(t, sent()) - press()) * 1.6 : 0)}<small> / 0:45</small></p>
          <p className="app-words"><Words id="wrong" t={t} /></p>
          <span className="shutter" data-on={on} style={{ transform: `translateX(-50%) scale(${r(1 - 0.14 * Math.sin(Math.PI * part(t, press() - 0.1, 0.22)))})` }}><i /></span>
        </div>
      )}
      <div className="fade" style={{ opacity: r(1 - part(t, sent(), 0.1)) }}><Wave at={between(tall ? box(65, 215, 830, 170) : box(65, 163, 830, 150), tall ? box(65, 394, 830, 180) : box(65, 330, 830, 150), open)} t={t} level={time => (time < when('wrong') - 0.1 ? 0 : loud('wrong', time))} /></div>
      {t > sent() && <div className="words" style={{ opacity: r(part(t, sent() + 0.1, 0.16)) }}><small>{text.said}</small><p><Marked say={WRONG} words={t > sent() + 0.72 ? ['am', 'in'] : []} tone="off" /></p></div>}
    </div>
  );
}

/* ---------- the app: your message comes back, right ---------- */

const Face = ({ t, talks }: { t: number; talks: boolean }) => (
  <svg viewBox="-17 -18.5 34 34" width="100%" height="100%"><Coach voice={0} listening={0} a={{ x: 0, y: 0, size: 1, tilt: Math.sin(t * 2.1) * 3, face: { open: talks ? Math.abs(Math.sin(t * 11)) * 0.7 : 0, wide: 0.9, blink: blink(t, 1), look: { x: 0, y: 0 }, happy: talks ? 0 : 0.6 } }} /></svg>
);

const Whole = ({ t, talks, up = 0, happy = 0.6 }: { t: number; talks: boolean; up?: number; happy?: number }) => (
  <svg viewBox="-21 -19 42 50" width="100%" height="100%"><Coach voice={talks ? 0.8 : 0} listening={0} a={{ x: 0, y: 0, size: 1, tilt: Math.sin(t * 2.2) * 3.5, face: { open: talks ? 0.15 + Math.abs(Math.sin(t * 11)) * 0.7 : 0, wide: 0.95, blink: blink(t, 1), look: { x: 0, y: -up }, happy: talks ? 0 : happy } }} /></svg>
);

/** The coach has room to stand on the tall film. On the wide one you see only the face. */
function Better({ t }: { t: number }) {
  const from = sent() + 0.5, says = from + 0.55, up = travel(t, again(), 0.55), gone = travel(t, keep(), 0.45), first = better(), last = tall ? box(0, 20, 880, 278) : said(), small = box(first.x, first.y + first.h - 124, 204, 124), b = t < says ? small : between(small, between(first, last, up), arrive(t, says, 0.35)), talks = t > says && t < says + 1.1;
  return (
    <div className="layer">
      {tall && <div className="coach" style={{ transform: move(0, 640 * (1 - land(t, sent() + 0.12, 0.5)) + leave(t, keep(), 0.3) * 700) }}><Whole t={t} talks={talks} up={0.6} /></div>}
      {t > from && <div className="layer" style={{ opacity: r(1 - part(t, keep(), 0.13)), transform: move(0, gone * 120) }}>
        {!tall && <div className="face" style={at(box(4, b.y + b.h - 122, 122, 122), { transform: `scale(${r(land(t, from))})` })}><Face t={t} talks={talks} /></div>}
        <div className="bubble" style={at(b, { transform: `scale(${r(land(t, from, 0.32))})` })}>
          {t < says ? <p className="typing">{[0, 1, 2].map(i => <i key={i} style={{ transform: `translateY(${r(-14 * Math.max(0, Math.sin((t - from) * 11 - i * 0.9)))}px)` }} />)}</p>
            : <div className="words" style={{ opacity: r(part(t, says + 0.1, 0.14)) }}><small>{text.better}</small><p><Marked say={RIGHT} words={['have', 'been', 'on']} tone="good" /></p></div>}
        </div>
        <p className="why" style={{ opacity: r(part(t, says + 0.55, 0.2) * (1 - part(t, again(), 0.12))) }}>{text.why}</p>
      </div>}
    </div>
  );
}

function Repeat({ t }: { t: number }) {
  const l = line('right');
  return (
    <div className="layer" style={{ opacity: r(1 - part(t, keep(), 0.13)), transform: move(0, travel(t, keep(), 0.45) * -120) }}>
      <div className="yours track" data-on={t > l.start - 0.1 && t < l.end + 0.1} style={at(box(0, 328, 960, tall ? 352 : 330), { background: 'var(--voice-soft)', transform: move(0, 1100 * (1 - arrive(t, again() + 0.02))) })}>
        <div className="words"><small>{text.you}</small><p><Words id="right" t={t} good={['have', 'been', 'on']} /></p></div>
        <Wave at={box(48, tall ? 240 : 232, 864, 76)} t={t} level={time => loud('right', time)} step={16} />
      </div>
      <p className="all" style={{ opacity: r(part(t, l.end + 0.1, 0.15)), transform: move(0, 16 * (1 - arrive(t, l.end + 0.1, 0.3))) }}><Icon name="check" size={44} />{text.all}</p>
    </div>
  );
}

/* ---------- a card, until the sentence is yours ---------- */

const HOP = 0.34, STOPS = [75, 260, 520, 860], GAP = 'I [have been] working [on] this since Monday.';
function Card({ t }: { t: number }) {
  const from = keep(), first = from + 0.62, hop = clamp((t - first) / HOP, 0, 3), i = Math.min(2, Math.floor(hop)), p = hop - i, floor = tall ? 660 : 610, high = (n: number) => 60 + (STOPS[n + 1] - STOPS[n]) * 0.24, x = mix(STOPS[i], STOPS[i + 1], p), y = floor - 4 * p * (1 - p) * high(i), open = first + HOP * 3 + 0.05;
  return (
    <div className="layer" style={{ transform: move(0, leave(t, over(), 0.35) * 1500) }}>
      <div className="paper" style={at(box(0, 20, 960, tall ? 356 : 330), { opacity: r(part(t, from + 0.12, 0.16)), transform: `scale(${r(mix(0.9, 1, land(t, from + 0.1, 0.4)))})` })}>
        <small>{text.when}</small><p>{GAP.split(/(\[[^\]]+\])/).map((x, k) => (x.startsWith('[') ? <i key={k} data-open={t > open}>{x.slice(1, -1)}</i> : x))}</p>
      </div>
      <svg className="hops" viewBox="0 0 960 980" style={{ opacity: r(part(t, from + 0.3, 0.2)) }}>
        <path d={`M${STOPS[0]} ${floor + 46}H${STOPS[3]}`} className="axis" />
        {[0, 1, 2].map(n => hop > n && <path key={n} d={`M${STOPS[n]} ${floor}Q${(STOPS[n] + STOPS[n + 1]) / 2} ${r(floor - 2 * high(n))} ${STOPS[n + 1]} ${floor}`} className="hop" pathLength={1} strokeDasharray={`${r(clamp(hop - n))} 2`} />)}
        {text.days.map((name, n) => <g key={name} opacity={r(0.4 + 0.6 * part(hop, n - 0.15, 0.15))}><circle cx={STOPS[n]} cy={floor + 46} r="10" /><text x={STOPS[n]} y={floor + 112}>{name}</text></g>)}
      </svg>
      <div className="token" style={{ left: r(x - 56), top: r(y - 40), opacity: r(part(t, from + 0.35, 0.15)) }}><i /><i /></div>
    </div>
  );
}

/* ---------- the end ---------- */

const SITE = 'learnwithyouragent.vercel.app';
function End({ t }: { t: number }) {
  const from = over() + 0.1, up = (wait: number, seconds = 0.5) => ({ transform: `translateY(${r(105 * (1 - arrive(t, from + wait, seconds)))}%)` }), fade = (wait: number) => ({ opacity: r(part(t, from + wait, 0.18)) });
  return (
    <div className="end">
      <div className="strips"><i className="blue" style={{ transform: move((land(t, from) - 1) * 900, 0) }} /><i className="red" style={{ transform: move((1 - land(t, from + 0.12)) * 1400, 0) }} /></div>
      <h1>{['Learn With', 'Your Agent'].map((x, i) => <span key={x}><b style={up(0.16 + i * 0.07)}>{x}</b></span>)}</h1>
      <p className="free" style={fade(0.5)}>{text.free}</p>
      <p className="tell" style={fade(0.75)}>{text.tell}</p>
      <p className="link" style={{ ...fade(1), transform: `scale(${r(land(t, from + 1, 0.35))})` }}>{SITE}</p>
      <div className="guide" style={up(0.4, 0.7)}><Whole t={t} talks={false} up={1} happy={1} /></div>
    </div>
  );
}

/* ---------- still pictures ---------- */

/** On top of the README: the app on a computer and on a phone, and something to press. */
const Readme = () => (
  <div className="layer">
    <div className="window" style={at(box(110, 96, 1330, 877))}><p className="bar"><i /><i /><i /></p><img src={desk} alt="" /></div>
    <div className="phone" style={at(box(1340, 150, 420, 876))}><img src={phone} alt="" /></div>
    <p className="press"><Icon name="play" size={44} />Watch the demo<small className="mono">{clock(Math.round(track.seconds))}</small></p>
  </div>
);
/** What people see when somebody sends them a link to the website: 1200 x 630. */
const Link = () => (
  <div className="link-card">
    <p className="brand"><Logo size={58} />Learn With Your Agent</p>
    <h1>Learn a language by speaking it, with the AI you already use</h1>
    <p className="bubble red">I <span className="off">am</span> working <span className="off">in</span> this since Monday.</p>
    <p className="bubble">I <span className="good">have been</span> working <span className="good">on</span> this since Monday.</p>
  </div>
);

/* ---------- the whole film ---------- */

function Film({ t }: { t: number }) {
  const show = (from: number, to: number, what: ReactNode) => (t >= from && t < to ? what : null);
  return (
    <>
      <Say t={t} from={-1} to={turn() + 0.1} say={text.turn} />
      <Say t={t} from={turn() + 0.3} to={opens() - 0.02} say={text.know} then={1} />
      <Say t={t} from={opens() + 0.14} to={press() - 0.2} say={text.built} />
      <Say t={t} from={press() - 0.06} to={sent()} say={text.wrong} />
      <Say t={t} from={sent() + 0.14} to={again()} say={text.fixed} />
      <Say t={t} from={again() + 0.14} to={keep()} say={text.again} />
      <Say t={t} from={keep() + 0.14} to={over()} say={text.card} />
      <div className="zone">
        {show(0, opens() + 0.62, <Meeting t={t} />)}
        {show(keep(), over() + 0.4, <Card t={t} />)}
        {show(again(), keep() + 0.4, <Repeat t={t} />)}
        {show(sent(), keep() + 0.4, <Better t={t} />)}
        {show(turn(), again() + 0.4, <Yours t={t} />)}
      </div>
      {show(over(), 1e4, <End t={t} />)}
    </>
  );
}

/** What moves on screen makes a quiet sound, one picture later. */
function sounds(): Sound[] {
  const one = (kind: Sound['kind'], ...times: number[]): Sound[] => times.map(x => ({ at: x, kind }));
  return [
    ...one('slide', turn() + 0.02, opens() + 0.05, sent() + 0.02, again() + 0.02, over() + 0.05), ...one('tick', turn() + 0.72, turn() + 1.08), ...one('thud', turn() + 1.53),
    ...one('tap', press()), ...one('pop', sent() + 0.55, sent() + 1.08, line('right').end + 0.12, ...[0, 1, 2].map(i => keep() + 0.62 + HOP * (i + 1))), ...one('chime', over() + 0.45),
  ];
}

/** Every written line is as large as its longest row allows. */
function measure() {
  const probe = Object.assign(document.createElement('p'), { className: 'say' }), room = tall ? 880 : 760, most = tall ? 122 : 108;
  probe.style.cssText = 'font-size:100px;visibility:hidden;height:auto'; document.getElementById('film')!.append(probe);
  SIZE = Object.fromEntries([text.turn, text.know, text.built, text.wrong, text.fixed, text.again, text.card].map(say => { const wide = Math.max(...say.split('|').map(row => { probe.innerHTML = '<span></span>'; const s = probe.firstElementChild as HTMLElement; s.textContent = plain(row); s.style.display = 'inline-block'; return s.offsetWidth; })); return [say, Math.min(most, Math.floor(room / wide * 100))]; }));
  probe.remove();
}

const root = createRoot(document.getElementById('film')!);
let last = '';
window.demo = {
  start: async (voices, shape, language) => {
    track = voices; tall = shape === 'tall'; text = TEXT[language];
    document.documentElement.dataset.shape = shape;
    await Promise.all([document.fonts.load('800 40px "Inter Variable"'), ...[desk, phone].map(src => { const i = new Image(); i.src = src; return i.decode(); })]);
    measure();
    window.demo.draw(0);
    return sounds();
  },
  picture: name => flushSync(() => root.render(name === 'link' ? <Link /> : <Readme />)),
  // Says whether anything changed since the last picture, so a still moment costs nothing.
  draw: t => { flushSync(() => root.render(<Film t={t} />)); const now = document.getElementById('film')!.innerHTML, changed = now !== last; last = now; return changed; },
};
