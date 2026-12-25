// The demo videos. Every picture depends only on the time, so a film can be drawn frame by frame, like the lessons of the app.
// What you see are parts of the app itself: its lesson stage, its coach and colleagues, its bubbles, its colours. `npm run demo` makes the files.
import '@fontsource-variable/inter/opsz.css';
import '../src/web/styles/base.css';
import '../src/web/styles/app.css';
import '../src/web/styles/stage.css';
import './film.css';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import simple from '../evals/answers/claude-simple.json';
import claude from '../evals/answers/claude.json';
import talks from '../evals/talks.json';
import pack from '../packs/english-for-software-engineers/pack.json';
import type { Mark } from '../src/shared/cues.ts';
import { INCIDENT } from '../src/shared/sample.ts';
import type { Lesson } from '../src/shared/schema.ts';
import { blink, mouth } from '../src/web/cast/acting.ts';
import { Coach, Guest } from '../src/web/cast/Cartoon.tsx';
import { PEOPLE } from '../src/web/cast/people.ts';
import { QrCode } from '../src/web/components/Phone.tsx';
import { Stage } from '../src/web/components/Stage.tsx';
import { SessionTape } from '../src/web/components/tape.tsx';
import { clock, Icon, Logo } from '../src/web/components/ui.tsx';
import { phrases } from './captions.ts';
import desk from './screens/desk.webp';
import phone from './screens/phone.webp';
import type { Sound, Track } from './voice.ts';

declare global { interface Window { demo: { start: (track: Track, tall: boolean) => Promise<Sound[]>; draw: (t: number) => boolean; picture: (name: 'readme' | 'link') => void } } }

/* ---------- the clock ---------- */

let track: Track = { lines: [], seconds: 0 }, tall = false, W = 1920, H = 1080;
const line = (id: string) => { const l = track.lines.find(x => x.id === id); if (!l) throw new Error(`The script has no line "${id}"`); return l; };
/** When something is said: the start of a line, or of the first word in it that begins like this. */
const when = (id: string, word?: string) => { const l = line(id); return word ? l.words.find(w => w.text.toLowerCase().startsWith(word))!.start : l.start; };
const until = (id: string) => line(id).end;
const loud = (id: string, t: number) => { const l = line(id); return l.loud[Math.floor((t - l.start) * 30)] ?? 0; };
/** Somebody talks for as long as you like: the good sentence of the learner, again and again. */
const talking = (t: number) => { const l = line('right').loud; return l[((Math.floor(t * 30) % l.length) + l.length) % l.length]; };

/* ---------- movement ---------- */

const r = (n: number) => Math.round(n * 100) / 100, clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n)), mix = (a: number, b: number, p: number) => a + (b - a) * p;
const part = (t: number, from: number, seconds: number) => clamp((t - from) / seconds);
/** Three ways to move: things arrive and settle, things leave faster and faster, and the camera does both. */
const arrive = (t: number, from: number, seconds = 0.6) => 1 - (1 - part(t, from, seconds)) ** 4;
const leave = (t: number, from: number, seconds = 0.35) => part(t, from, seconds) ** 2.6;
const travel = (t: number, from: number, seconds = 0.8) => { const p = part(t, from, seconds); return p < 0.5 ? 8 * p ** 4 : 1 - (2 - 2 * p) ** 4 / 2; };
/** Lands a little too far and comes back. */
const land = (t: number, from: number, seconds = 0.45) => { const p = part(t, from, seconds) - 1; return 1 + 2.5 * p ** 3 + 1.5 * p ** 2; };
/** What gravity does to something that loses its hold. */
const fall = (t: number, from: number) => 2600 * Math.max(0, t - from) ** 2;

type Box = { x: number; y: number; w: number; h: number };
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const between = (a: Box, b: Box, p: number) => box(mix(a.x, b.x, p), mix(a.y, b.y, p), mix(a.w, b.w, p), mix(a.h, b.h, p));
const at = (b: Box, more: CSSProperties = {}): CSSProperties => ({ left: r(b.x), top: r(b.y), width: r(b.w), height: r(b.h), ...more });
const move = (x: number, y: number, scale = 1, turn = 0) => `translate(${r(x)}px, ${r(y)}px) scale(${Math.round(scale * 1e4) / 1e4}) rotate(${r(turn)}deg)`;
/** Shows only this part of something. */
const only = (b: Box, w: number, h: number, round: number) => `inset(${[b.y, w - b.x - b.w, h - b.y - b.h, b.x].map(n => `${r(Math.max(0, n))}px`).join(' ')} round ${r(round)}px)`;

/* ---------- your voice ---------- */

const STEP = 1 / 15;
/** Your voice as red bars, like in the recorder of the app. The newest bar is on the right. Silence is a row of dots. */
function Wave({ at: b, t, level, step = 18, flat = 0 }: { at: Box; t: number; level: (time: number) => number; step?: number; /** 1 turns the bars into one solid strip */ flat?: number }) {
  const room = Math.max(1, Math.floor(b.w / step)), dot = step * 0.56, now = Math.floor(t / STEP + 0.001);
  let d = '';
  for (let i = 0; i < room; i++) { const high = Math.max(0, mix(Math.min(1, level((now - (room - 1 - i)) * STEP)) ** 0.75, 1, flat) * b.h - dot); d += `M${r((i + 0.5) * step)} ${r((b.h - high) / 2)}v${r(high + 0.01)}`; }
  return <svg className="wave" style={at(b, flat ? { borderRadius: r(b.h / 2) } : {})} viewBox={`0 0 ${r(b.w)} ${r(b.h)}`} preserveAspectRatio="none"><path d={d} strokeWidth={r(mix(dot, step * 1.15, flat))} /></svg>;
}

/** Words that appear when they are said. `flag` marks some of them after the line. */
function Words({ id, t, flag = [], good }: { id: string; t: number; flag?: string[]; good?: boolean }) {
  const l = line(id);
  return <>{l.words.map((w, i) => <span key={i} className={t > (good ? w.end : l.end) && flag.includes(w.text.replace(/[.,]/g, '')) ? (good ? 'word right' : 'word off') : 'word'} style={{ opacity: t >= w.start - 0.04 ? 1 : 0 }}>{w.text} </span>)}</>;
}

/* ---------- 1. a meeting ---------- */

const TEAM = [{ name: 'Maya', back: '#dde7e3', who: PEOPLE[0] }, { name: 'Leo', back: '#efe6d7', who: PEOPLE[1] }, { name: 'Tom', back: '#e2e2ea', who: PEOPLE[3] }];
const EYES = [{ x: 0.7, y: 0.7 }, { x: 0, y: 1 }, { x: 0.9, y: 0.1 }];
const tiles = () => (tall ? [box(42, 200, 486, 572), box(552, 200, 486, 572), box(42, 796, 486, 572), box(552, 796, 486, 572)] : [box(96, 44, 852, 420), box(972, 44, 852, 420), box(96, 488, 852, 420), box(972, 488, 852, 420)]);

function Colleague({ index, t, say, look, happy }: { index: number; t: number; say?: string; look: number; happy: number }) {
  const { who } = TEAM[index], b = tiles()[index], high = 47, wide = high * b.w / b.h, marks: Mark[] = say ? line(say).words.map(w => ({ text: w.text, start: w.start, end: w.end })) : [], speaks = say && t >= when(say) && t < until(say);
  const sway = Math.sin(t * (0.9 + index * 0.13) + index * 2), nod = happy ? Math.max(0, Math.sin((t - index * 0.2) * 5)) * happy : 0;
  return (
    <svg viewBox={`${r(-wide / 2)} -20.5 ${r(wide)} ${high}`} width="100%" height="100%">
      <Guest who={who} raise={0} a={{ x: 0, y: nod * 0.7, size: 1, tilt: sway * 1.1 + (speaks ? Math.sin(t * 3.4) * 1.6 : 0) - look * EYES[index].x * 3, face: { ...(speaks ? mouth(marks, t) : { open: 0, wide: mix(0.55, 1.5, happy) }), blink: blink(t, index + 4), look: { x: r(EYES[index].x * look), y: r(EYES[index].y * look) }, happy } }} />
    </svg>
  );
}

function Meeting({ t, again }: { t: number; again?: boolean }) {
  const all = tiles(), you = all[3], ask = again ? (tall ? null : 'ask-again') : 'ask', say = again ? 'right' : 'freeze', from = ask ? when(ask) : when(say), turn = ask ? until(ask) + (again ? 0.02 : 0.2) : from - 0.5, over = until(say) + (again ? 0 : 0.12);
  // The camera goes to the person who asks, to you when it is your turn, and back when everybody waits.
  const everyone = { x: W / 2, y: H / 2, z: 1 }, focus = (b: Box, margin: number) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, z: Math.min(W / (b.w * margin), (tall ? 1230 : 900) / (b.h * margin)) });
  const first = again ? everyone : focus(all[0], 1.1), mine = focus(you, tall ? 1.1 : 1.08), a = travel(t, turn, 0.75), z = travel(t, over, 0.7);
  const eye = (k: 'x' | 'y' | 'z') => mix(mix(first[k], mine[k], a), everyone[k], z), closer = 1 + 0.02 * clamp((t - turn) / 7) * (1 - z), middle = mix(tall ? 860 : 462, H / 2, again ? 1 - a * (1 - z) : z);
  const speaking = t >= when(say) - 0.05 && t < until(say) + 0.1, asked = ask && t >= when(ask) && t < until(ask) + 0.1, thanks = again && t >= when('thanks') && t < until('thanks') + 0.1, look = again ? arrive(t, turn, 0.4) * (1 - arrive(t, over + 0.9, 0.5)) : arrive(t, turn, 0.4), happy = again ? arrive(t, until(say) - 0.4, 0.5) : 0;
  const out = again ? 0 : travel(t, when('write') - 0.42, 0.55), shape = between(you, box(-20, -20, W + 40, H + 40), out);
  return (
    <div className="shot blank" style={again ? { transform: move(0, push(t) - (tall ? -H : H)) } : undefined}>
      <div className="world" style={{ transform: `translate(${W / 2}px, ${r(middle)}px) scale(${Math.round(eye('z') * closer * 1e4) / 1e4}) translate(${r(-eye('x'))}px, ${r(-eye('y'))}px)` }}>
        {TEAM.map((p, i) => <div key={p.name} className="tile" data-on={i === 0 && !!(asked || thanks)} style={at(all[i], { background: p.back })}><Colleague index={i} t={t} say={i ? undefined : thanks ? 'thanks' : ask ?? undefined} look={look} happy={happy} /><b className="name">{p.name}</b></div>)}
        <div className="tile you" data-on={speaking} style={at(shape, out ? { background: `color-mix(in oklab, var(--voice-soft), var(--bg) ${r(out * 100)}%)`, borderRadius: r(30 * (1 - out)) } : {})}>
          {out < 0.6 && <><p className="spoken" style={{ opacity: 1 - out * 1.6 }}><Words id={say} t={t} flag={again ? ['from', 'to'] : []} good={again} /></p>
            <Wave at={box(40, tall ? 360 : 246, you.w - 80, tall ? 120 : 90)} t={t} level={time => loud(say, time)} step={12} /><b className="name" style={{ opacity: 1 - out * 1.6 }}><Icon name="mic" size={22} />You</b></>}
        </div>
      </div>
    </div>
  );
}

/* ---------- 2. writing is not speaking ---------- */

const MESSAGE = 'The payment service was down from nine to ten yesterday. We found the bug and put the index back.';
const flatLine = () => (tall ? box(90, 700, 900, 220) : box(260, 500, 1400, 250));

/** Somebody asks, and you have to speak. */
const asker = () => (tall ? box(200, 330, 680, 420) : box(660, 86, 600, 330));
function Asks({ t, gone }: { t: number; gone: number }) {
  const from = when('write', 'someone') - 0.15, b = asker();
  return t > from && <div className="tile" data-on={t < gone} style={at(b, { background: TEAM[0].back, transform: move(0, -(b.y + b.h + 40) * (1 - arrive(t, from, 0.55) + leave(t, gone, 0.3))) })}><Colleague index={0} t={t} say="write" look={1} happy={0} /><b className="name">Maya</b></div>;
}

function Writing({ t }: { t: number }) {
  const start = when('write') - 0.05, then = when('write', 'then'), speak = when('write', 'speak'), typed = Math.floor(part(t, start + 0.05, (then - start) * 0.82) * MESSAGE.length), sent = leave(t, then - 0.05, 0.4), b = tall ? box(70, 480, 940, 560) : box(250, 250, 1420, 430), l = flatLine();
  const asks = travel(t, speak, 0.5), caret = box(W / 2 - 5, l.y + l.h / 2 - 60, 10, 120), long = arrive(t, speak + 0.22, 0.5);
  return (
    <div className="shot">
      <div className="paper message" style={at(b, { transform: move(0, 40 * (1 - arrive(t, start - 0.1, 0.5)) - sent * (b.y + b.h + 60), 0.94 + 0.06 * arrive(t, start - 0.15, 0.5)), opacity: r(part(t, start - 0.2, 0.15)) })}>
        <p className="to"><b>#</b> payments</p>
        <p>{MESSAGE.slice(0, typed)}<i className="caret" style={{ opacity: typed < MESSAGE.length || Math.floor(t * 2.2) % 2 ? 1 : 0 }} /></p>
      </div>
      {t > then && (asks < 0.45
        ? <i className="line-caret" style={at(between(caret, box(W / 2 - 5, l.y + l.h / 2 - 5, 10, 10), asks * 2.2), { opacity: r(part(t, then + 0.12, 0.1)) * (asks || Math.floor((t - then) * 2.6) % 2 === 0 ? 1 : 0), background: asks ? 'var(--voice-fill)' : 'var(--ink)' })} />
        : <Wave at={between(box(W / 2 - 9, l.y, 18, l.h), l, long)} t={t} level={() => 0} />)}
      <Asks t={t} gone={1e4} />
    </div>
  );
}

/* ---------- 3. cards do not make a voice ---------- */

const PAIRS = [['outage', 'queda'], ['rollback', 'reversão'], ['deploy', 'implantação'], ['latency', 'latência'], ['queue', 'fila']];
const burst = () => when('cards', 'speaking') - 0.05;
/** The second meeting pushes the part before it away: from above, or from below on the tall film. */
const back = () => (tall ? when('right') : when('ask-again')) - 0.6;
const push = (t: number) => (tall ? -H : H) * travel(t, back(), 0.55);
const spoken = (t: number, from: number) => (time: number) => talking(time) * land(t, from, 0.35);

function Flashcards({ t }: { t: number }) {
  const l = flatLine(), from = when('cards') - 0.2, up = burst(), floor = l.y + l.h / 2 - 22;
  return (
    <div className="shot">
      <Wave at={l} t={t} level={t < up ? () => 0 : spoken(t, up)} />
      <Asks t={t} gone={from} />
      {PAIRS.map(([word, meaning], i) => {
        const drop = from + i * 0.24, down = Math.min(floor - 170, -200 + 5200 * Math.max(0, t - drop) ** 2), hit = drop + Math.sqrt((floor + 30) / 5200), bounce = t > hit ? -26 * Math.sin(Math.PI * part(t, hit, 0.22)) : 0, fly = Math.max(0, t - up - i * 0.02), push = [-1.1, -0.5, 0.1, 0.6, 1.2][i];
        return t > drop && fly < 1.2 && <div key={word} className="paper word-card" style={at(box(l.x + 36 + i * 270, 0, 250, 170), { transform: move(push * fly * 620, down + bounce - fly * 2300 + fly * fly * 1500, 1, [-2, 1.5, -1, 2, -1.5][i] + push * fly * 260) })}><b>{word}</b>{meaning}</div>;
      })}
    </div>
  );
}

/* ---------- 4. your agent becomes a coach ---------- */

const logoAt = () => (tall ? { x: 90, y: 330, k: 11.5 } : { x: 130, y: 178, k: 13 });
const strips = ({ x, y, k }: { x: number; y: number; k: number }) => ({ blue: box(x, y, 20 * k, 7 * k), red: box(x + 6 * k, y + 11 * k, 20 * k, 7 * k) });
const cardAt = () => (tall ? box(90, 930, 900, 470) : box(1060, 172, 730, 560));

/** Your voice becomes the red strip of the logo. The coach joins as the blue one. */
function Strips({ t, from, level }: { t: number; from: number; level: (time: number) => number }) {
  const s = strips(logoAt()), p = travel(t, from, 0.6), blue = land(t, from + 0.5, 0.5);
  return <>{p < 1 ? <Wave at={between(flatLine(), s.red, p)} t={t} level={level} flat={p} step={mix(18, 12, p)} /> : <i className="strip red" style={at(s.red)} />}{t > from + 0.5 && <i className="strip blue" style={at(s.blue, { transform: move((blue - 1) * (s.blue.x + s.blue.w + 40), 0) })} />}</>;
}

const Room = ({ t, id }: { t: number; id: string }) => {
  const marks = line(id).words.map(w => ({ text: w.text, start: w.start, end: w.end })), face = mouth(marks, t), talks = t >= when(id) && t < until(id);
  return <svg className="room-card" viewBox={tall ? '-32 -18 64 40' : '-30 -19 60 46'} preserveAspectRatio="xMidYMid slice"><Coach voice={talks ? face.open : 0} listening={0} a={{ x: 0, y: Math.sin(t * 1.7) * 0.5, size: 1.06, tilt: Math.sin(t * 1.3) * 2 + (talks ? Math.sin(t * 4) * 1.3 : 0), face: { ...(talks ? face : { open: 0, wide: 0.9 }), blink: blink(t, 1), look: { x: 0, y: 0 }, happy: 0 } }} /></svg>;
};

function Name({ t, from, children }: { t: number; from: number; children?: ReactNode }) {
  const l = logoAt();
  return <div className="title" style={{ left: l.x, top: l.y + 18 * l.k + (tall ? 44 : 50) }}>{['Learn With', 'Your Agent'].map((x, i) => <h1 key={x}><span style={{ transform: `translateY(${r(105 * (1 - arrive(t, from + i * 0.09, 0.65)))}%)` }}>{x}</span></h1>)}{children}</div>;
}

const agentFrom = () => when('coach') - 0.3;
function Agent({ t }: { t: number }) {
  const from = agentFrom(), shown = when('coach', 'the'), flip = when('coach', 'into') - 0.1, p = part(t, flip, 0.55), turn = Math.abs(Math.cos(Math.PI * (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2))), b = cardAt(), exit = tall ? 0 : leave(t, lessonFrom(), 0.4), up = tall ? leave(t, when('explain') - 0.45, 0.35) * -H : 0, letters = Math.floor(part(t, shown + 0.35, 0.5) * 7), second = Math.floor(part(t, shown + 0.95, 0.4) * 6);
  return (
    <div className="shot" style={{ transform: move(0, up) }}>
      <div className="layer" style={{ transform: move(-exit * 1100, 0) }}><Strips t={t} from={from} level={spoken(t, tall ? from - 0.15 : burst())} /><Name t={t} from={from + 0.55} /></div>
      {t > shown && (tall || t < lessonFrom()) && (
        <div className="flip" style={at(b, { transform: `translateY(${r(70 * (1 - arrive(t, shown, 0.5)))}px) scaleX(${r(Math.max(0.02, turn))})`, opacity: r(part(t, shown, 0.15)) })}>
          {p < 0.5 ? <div className="terminal big"><p className="dots"><i /><i /><i /></p><p><b>$</b> {'claude '.slice(0, letters)}</p><p style={{ opacity: letters < 7 ? 0 : 1 }}><b>$</b> {'codex '.slice(0, second)}{Math.floor(t * 3) % 2 === 0 && <i className="caret" />}</p></div> : <Room t={t} id="coach" />}
        </div>
      )}
    </div>
  );
}

/* ---------- 5. one session ---------- */

const MINUTES = { recall: 3, listen: 10, speak: 14, keep: 3 }, source = pack.topics.find(x => x.id === 'incidents')!.lesson as unknown as Lesson;
const lessonFrom = () => when('lesson') - 0.35;

/** The strip on top of a session: where we are. */
function Tape({ t }: { t: number }) {
  const from = tall ? when('explain') - 0.5 : lessonFrom() + 0.15, end = tall ? back() : when('computer') - 0.45, speak = when('explain') - 0.2, keep = tall ? 1e3 : when('card') - 0.2, step = t > keep ? 'keep' : t > speak ? 'speak' : 'listen';
  const done = { recall: 0, ...(step !== 'listen' && { listen: 0 }), ...(step === 'keep' && { speak: 0 }) };
  return t > from && t < end + 0.4 && <div className="session-top tape-top" style={{ transform: move(0, -190 * (1 - arrive(t, from, 0.5)) - 190 * leave(t, end, 0.35)) }}><SessionTape minutes={MINUTES} done={done} at={step} /></div>;
}

const FIRST = 'Next, describe who is affected, what they see, and what still works.';
function LessonShot({ t }: { t: number }) {
  const from = lessonFrom(), write = when('lesson', 'your') - 0.12, draws = when('lesson', 'draws') - 0.1, end = when('explain') - 0.4, full = box(320, 152, 1280, 720), shift = travel(t, write, 0.65), gone = leave(t, end, 0.4), card = cardAt();
  // The coach on the card is the coach of the lesson, seen from close. The camera goes back until the whole lesson is in view.
  const lesson = useMemo<Lesson>(() => ({ ...source, scenes: [source.scenes[0], source.scenes[2]] }), []), open = travel(t, from, 0.6), s = t - write;
  const marks = [{ text: FIRST, start: 0.5, end: draws - write + 0.2 }, { text: line('lesson').words.filter(w => w.start >= draws - 0.2).map(w => w.text).join(' '), start: draws - write + 0.25, end: until('lesson') - write }];
  const text = JSON.stringify({ kind: 'points', heading: 'Describe the impact', items: lesson.scenes[1].items, say: lesson.scenes[1].say }, null, 2), letters = Math.floor(part(t, write + 0.35, draws - write - 0.35) * 250);
  const near = mix(2, 1, open), coach = { x: full.w * 0.856, y: full.h * 0.5 }, dx = mix(card.x + card.w / 2 - coach.x * 2, full.x, open), dy = mix(card.y + card.h / 2 - coach.y * 2, full.y, open), zoom = near * mix(1, 0.875, shift);
  const place = { left: 0, top: 0, width: full.w, height: full.h, transformOrigin: '0 0', transform: move(mix(dx, 744, shift), mix(dy, 197, shift), zoom) }, seen = between(box((card.x - dx) / near, (card.y - dy) / near, card.w / near, card.h / near), box(0, 0, full.w, full.h), open);
  return (
    <div className="shot" style={{ transform: move(0, -1080 * gone) }}>
      {t > write && <pre className="source" style={at(box(80, 197, 600, 630), { transform: move(-720 * (1 - arrive(t, write + 0.05, 0.6)), 0) })}>{text.slice(0, letters)}</pre>}
      <div className="screen" style={{ ...place, clipPath: open < 1 ? only(seen, full.w, full.h, mix(23, 34, open)) : undefined }}>
        {t < write ? <Stage lesson={lesson} scene={0} t={t - from + 0.4} clock={t} marks={[{ text: line('lesson').text.split('. ')[0], start: when('lesson') - from + 0.4, end: write - from + 0.3 }]} look="cartoon" />
          : <><Stage lesson={lesson} scene={1} t={s} clock={t} marks={marks} look="text" />{t > draws && <div className="screen over" style={{ clipPath: `inset(0 0 0 ${r(100 - 100 * travel(t, draws, 0.55))}%)` }}><Stage lesson={lesson} scene={1} t={s} clock={t} marks={marks} look="cartoon" /></div>}</>}
      </div>
    </div>
  );
}

const panel = () => (tall ? box(60, 440, 960, 930) : box(240, 150, 1440, 736)), said = () => (tall ? box(170, 520, 850, 300) : box(430, 172, 1300, 272));
const FIX = INCIDENT.fixes[0];
/** The words that changed. */
const Marked = ({ text, words, className }: { text: string; words: string[]; className: string }) => <>{text.split(/(\s+)/).map((w, i) => (words.includes(w) ? <mark key={i} className={className}>{w}</mark> : w))}</>;

function Speaking({ t }: { t: number }) {
  const from = when('explain') - 0.32, go = when('explain', tall ? 'something' : 'the') + 0.1, end = when('fixed') - 0.12, b = panel(), p = travel(t, end, 0.5), on = t > go, real = tall ? 0 : t - when('wrong'), seconds = !on ? 0 : tall ? (t - go) * 11 : real > -0.2 ? 27 + real : part(t, go, when('wrong') - go) * 27;
  const level = (time: number) => (time < go ? 0 : tall || time < when('wrong') - 0.25 ? talking(time * 1.13) * 0.9 : loud('wrong', time));
  return (
    <div className="shot">
      <div className="paper recorder" style={at(between(b, said(), p), { transform: move(0, (H - b.y) * (1 - arrive(t, from, 0.6))), background: p ? `color-mix(in oklab, var(--surface), var(--voice-soft) ${r(p * 100)}%)` : undefined, borderRadius: r(mix(46, 56, p)) })}>
        <div style={{ opacity: r(1 - part(t, end, 0.15)) }}>
          <p className="task">A teammate asks for an update about a production problem.</p>
          <p className="time mono">{clock(seconds)}<small> of 1:15</small></p>
          <Wave at={tall ? box(70, 400, 820, 220) : box(110, 300, 1220, 170)} t={t} level={level} step={17} />
          <p className="now">{tall ? on && 'Keep going. Mistakes are fine, silence is not.' : t > when('wrong') - 0.1 ? <Words id="wrong" t={t} /> : on && 'Keep going. Mistakes are fine, silence is not.'}</p>
          <span className="shutter" data-on={on} style={{ transform: `translateX(-50%) scale(${r(1 - 0.12 * Math.sin(Math.PI * part(t, go - 0.12, 0.24)))})` }}><i /></span>
        </div>
      </div>
    </div>
  );
}

const better = () => (tall ? box(60, 880, 880, 300) : box(190, 476, 1300, 272)), modelAt = () => box(190, 172, 1300, 290);
function Fixed({ t }: { t: number }) {
  const from = when('fixed') - 0.1, wait = when('fixed', 'later') + 0.1, say = when('fixed', 'comes'), why = until('fixed') + 0.25, s = said(), end = tall ? 1e3 : when('shadow') - 0.25, gone = leave(t, end, 0.35), q = part(t, from, wait - from), ring = 2 * Math.PI * 26, grown = tall ? better() : between(better(), modelAt(), travel(t, end, 0.6));
  return (
    <div className="shot" style={tall ? { transform: move(0, push(t)) } : undefined}>
      <div className="bubble red" style={at(s, { opacity: r(part(t, from + 0.25, 0.2)), transform: move(tall ? 0 : gone * 1500, 0) })}><small>You said</small><p><Marked text={FIX.said} words={t > say ? ['since', 'until'] : []} className="off" /></p></div>
      <p className="waiting" style={{ left: tall ? 60 : 210, top: tall ? 905 : 545, opacity: r(part(t, from + 0.4, 0.2) * (1 - part(t, say - 0.18, 0.12))) }}><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" /><circle cx="32" cy="32" r="26" strokeDasharray={`${r(ring * q)} 200`} /></svg><b className="mono">{Math.round(q * 12)} s</b> Claude Code reads your talk</p>
      {t > say && <div className={`bubble blue${!tall && t > end + 0.3 ? ' grown' : ''}`} style={at(grown, { transform: `scale(${r(land(t, say, 0.45))})`, transformOrigin: '0 100%' })}><small>Say</small><p><Marked text={FIX.better} words={['from', 'to']} className="good" /></p></div>}
      <p className="why" style={{ left: better().x + 14, top: better().y + better().h + 26, width: better().w, opacity: r(arrive(t, why, 0.4) * (1 - part(t, end, 0.15))) }}>{FIX.why}</p>
    </div>
  );
}

function Shadowing({ t }: { t: number }) {
  const from = when('shadow') - 0.05, m = line('model'), end = when('card') - 0.25, b = modelAt(), y = box(430, 488, 1300, 354), gone = travel(t, end, 0.55), on = t >= m.start - 0.05, l = line('repeat'), shut = flashAt(), target = box(shut.x, shut.y, shut.w, shut.h);
  return (
    <div className="shot">
      <div className="bubble blue track" data-on={on && t < m.end + 0.1} style={at(between(b, target, gone), { opacity: r((t > from + 0.36 ? 1 : 0) * (1 - part(t, end + 0.3, 0.2))) })}><small>The voice</small><p>{m.words.map((w, i) => <span key={i} className="word" style={{ opacity: !on || t > w.start || t > m.end + 0.1 ? 1 : 0.55 }}>{w.text} </span>)}</p></div>
      <div className="bubble red track" style={at(between(y, target, gone), { transform: move(0, 700 * (1 - arrive(t, from + 0.1, 0.6))), opacity: r(1 - part(t, end + 0.2, 0.25)) })}><small>You</small>
        {t < l.start - 0.05 ? <p className="quiet">Speak at the same time as the voice.</p> : <p><Words id="repeat" t={t} /></p>}
        <Wave at={box(50, 262, 1200, 66)} t={t} level={time => loud('repeat', time)} step={15} />
      </div>
      {t > l.end + 0.1 && <p className="came" style={{ left: 452, top: 858, opacity: r(arrive(t, l.end + 0.1, 0.35) * (1 - part(t, end, 0.15))) }}><Icon name="check" size={38} />Every word came through.</p>}
    </div>
  );
}

const flashAt = () => box(480, 150, 960, 380), DAYS = [['Today', 0], ['2 days', 0.17], ['11 days', 0.4], ['6 weeks', 0.68], ['5 months', 1]] as const;
function Card({ t }: { t: number }) {
  const from = when('card') - 0.05, comes = when('card', 'comes') + 0.25, open = when('card', 'until') - 0.1, b = flashAt(), end = when('computer') - 0.42, x0 = 300, x1 = 1620, y = 742, step = 0.44, hop = clamp((t - comes) / step, 0, 4), i = Math.min(3, Math.floor(hop)), p = hop - i, px = (n: number) => mix(x0, x1, DAYS[n][1]);
  const high = (n: number) => 46 + (px(n + 1) - px(n)) * 0.17, where = { x: mix(px(i), px(i + 1), p), y: y - 4 * p * (1 - p) * high(i) }, gone = leave(t, end, 0.35);
  return (
    <div className="shot" style={{ transform: move(0, 1000 * gone), opacity: r(part(t, from + 0.1, 0.2)) }}>
      <div className="paper flashcard" style={at(b)}><p className="hint">{FIX.situation}</p><p className="answer">{FIX.gap!.split(/(_{2,})/).map((x, k) => (/^_/.test(x) ? <i key={k} data-open={t > open + (k - 1) * 0.09}>{k === 1 ? 'from' : 'to'}</i> : x))}</p></div>
      <svg className="hops" viewBox={`0 0 ${W} ${H}`}>
        <path d={`M${x0} ${y + 46}H${x1}`} className="axis" />
        {DAYS.slice(1).map(([name], n) => hop > n && <path key={name} d={`M${r(px(n))} ${y}Q${r((px(n) + px(n + 1)) / 2)} ${r(y - 2 * high(n))} ${r(px(n + 1))} ${y}`} className="hop" pathLength={1} strokeDasharray={`${r(clamp(hop - n))} 2`} />)}
        {DAYS.map(([name], n) => <g key={name} opacity={r(0.35 + 0.65 * part(hop, n - 0.15, 0.15))}><circle cx={r(px(n))} cy={y + 46} r="9" /><text x={r(px(n))} y={y + 106}>{name}</text></g>)}
      </svg>
      <div className="token" style={{ left: r(where.x - 52), top: r(where.y - 34), opacity: r(part(t, comes - 0.35, 0.2)) }}><i /><i /></div>
    </div>
  );
}

/* ---------- 6. where it runs ---------- */

const SITE = 'learnwithyouragent.vercel.app', CODE = 'github.com/Guilhermennf/learnwithyouragent';
const REPLY = [`"said": "${FIX.said}",`, `"better": "${FIX.better}",`, `"why": "${FIX.why}"`];
function Runs({ t }: { t: number }) {
  const from = when('computer') - 0.32, no = when('computer') + 0.42, server = when('computer', 'server') + 0.15, starts = when('computer', 'starts') - 0.15, plan = when('computer', 'plan') - 0.35, web = when('website') - 0.3, qr = when('website', 'and') - 0.05, inside = when('website', 'same') - 0.1, enter = when('website', 'inside') - 0.15, scan = when('website', 'opens') + 0.25, end = when('test') - 0.42;
  const q = travel(t, web, 0.7), gone = leave(t, end, 0.4), left = travel(t, qr, 0.65), win = between(between(box(150, 150, 980, 656), box(150, 96, 1230, 814), q), box(70, 150, 1010, 676), left), slip = fall(t, no), drop = fall(t, server), command = 'claude -p --output-format json --json-schema …', typed = Math.floor(part(t, starts + 0.3, 0.7) * command.length);
  const lines = REPLY.join('\n'), answer = Math.floor(part(t, starts + 1.25, 0.9) * lines.length);
  return (
    <div className="shot" style={{ transform: move(0, -1080 * gone) }}>
      <div className="place" style={{ opacity: r(1 - part(t, web, 0.3)), transform: move(0, 60 * (1 - arrive(t, from, 0.6))) }}><b>Your computer</b></div>
      <div className="window" style={at(win, { transform: move(0, 1000 * (1 - arrive(t, from, 0.65))) })}>
        <p className="bar"><i /><i /><i />{q > 0.5 && <span>{SITE.slice(0, Math.floor(part(t, web + 0.45, 0.6) * SITE.length))}</span>}</p><img src={desk} alt="" />
      </div>
      {slip < 1400 && <div className="paper signup" style={at(box(430, 250, 470, 440), { transform: move(-slip * 0.12, 1000 * (1 - arrive(t, from + 0.08, 0.55)) + slip, 1, -slip * 0.022) })}><b>Create an account</b><i /><i /><em>Sign up</em></div>}
      {drop < 1400 && <div className="server" style={at(box(1330, 230, 360, 450), { transform: move(drop * 0.1, 1000 * (1 - arrive(t, from + 0.16, 0.55)) + drop, 1, drop * 0.018) })}>{[0, 1, 2].map(i => <i key={i}><b /><b /></i>)}</div>}
      {t > starts && q < 1 && (
        <div className="terminal agent" style={at(box(1070, 214, 760, 520), { transform: move(q * 300, 0, r(land(t, starts, 0.45)) * (1 - 0.3 * q)), opacity: r(1 - part(t, web, 0.25)) })}>
          <p className="dots"><i /><i /><i /></p><p><b>$</b> {command.slice(0, typed)}</p><pre>{lines.slice(0, answer)}</pre>
        </div>
      )}
      {t > plan && q < 0.6 && <p className="plan" style={{ left: 1158, top: 766, opacity: r(1 - part(t, web, 0.2)), transform: move(0, 30 * (1 - arrive(t, plan, 0.4))) }}><Icon name="check" size={36} />Claude Code or Codex, with your plan</p>}
      {['The app', 'The database', 'Your cards'].map((x, i) => { const own = inside + i * 0.2, into = travel(t, enter + i * 0.1, 0.6); return t > own && into < 1 && <p key={x} className="inside" style={{ left: 1440, top: 300 + i * 120, opacity: r(1 - part(into, 0.75, 0.25)), transform: move(-700 * into, (1 - i) * 120 * into, land(t, own, 0.4) * (1 - 0.6 * into)) }}>{x}</p>; })}
      {t > qr && <div className="paper qr-card" style={at(box(1150, 300, 330, 330), { transform: `scale(${r(land(t, qr + 0.15, 0.45))})`, opacity: r(part(t, qr + 0.15, 0.1)) })}><QrCode text={`https://${SITE}`} /></div>}
      {t > qr && <div className="phone" style={at(box(1500, 108, 370, 772), { transform: move(0, 1000 * (1 - arrive(t, qr + 0.3, 0.7))) })}><img src={phone} alt="" style={{ opacity: r(part(t, scan, 0.15)), transform: `scale(${r(0.86 + 0.14 * arrive(t, scan, 0.45))})` }} /></div>}
    </div>
  );
}

/* ---------- 7. does it work? ---------- */

type Answers = { replies: Record<string, { answer: { fixes: { said: string }[] } }> };
const CLEAN = talks.filter(x => x.kind === 'correct'), PLANTED = talks.reduce((n, x) => n + (x.mistakes?.length ?? 0), 0);
/** Every sentence that somebody marked, cut out of the talk. */
function cut(text: string, marks: string[]) {
  let rest = [{ text, mark: -1 }];
  marks.forEach((m, k) => { rest = rest.flatMap(x => { const i = x.mark < 0 ? x.text.indexOf(m) : -1; return i < 0 ? [x] : [{ text: x.text.slice(0, i), mark: -1 }, { text: m, mark: k }, { text: x.text.slice(i + m.length), mark: -1 }]; }); });
  return rest.filter(x => x.text);
}
const place = (i: number) => box(72 + (i % 5) * 248, 52 + Math.floor(i / 5) * 214, 236, 202);
const changed = (id: string) => (simple as unknown as Answers).replies[id].answer.fixes.map(f => f.said);

function Tested({ t }: { t: number }) {
  const from = when('test') - 0.3, planted = when('test', 'thirty') - 0.05, finds = when('test', 'claude') + 0.05, end = when('alone') - 0.38, gone = leave(t, end, 0.35), found = Math.round(part(t, finds, 1) * PLANTED);
  let n = 0;
  return (
    <div className="shot">
      {talks.map((talk, i) => {
        const start = from + 0.02 * (i % 5 + Math.floor(i / 5) * 2);
        if (talk.kind === 'correct' && t >= end) return null; // these four go on to the next part
        return <p key={talk.id} className="paper talk" style={at(place(i), { transform: move(-1900 * gone, 900 * (1 - arrive(t, start, 0.6))) })}>{cut(talk.said, talk.mistakes ?? []).map((x, k) => { if (x.mark < 0) return x.text; const mine = n++; return <mark key={k} className={mine < found ? 'found' : t > planted + mine * 0.018 ? 'off' : ''}>{x.text}</mark>; })}</p>;
      })}
      <div className="score" style={{ left: 1350, top: 190, transform: move(700 * (1 - arrive(t, from + 0.3, 0.6)) + 700 * leave(t, end, 0.3), 0) }}><b className="mono">{t < planted ? talks.length : t < finds ? PLANTED : found}</b><p>{t < planted ? 'invented talks' : t < finds ? 'mistakes inside them' : `of ${PLANTED} mistakes found`}</p><small style={{ opacity: r(part(t, finds + 0.15, 0.25)) }}>Claude Code. Codex finds 34.<br />Invented talks, one run, 25 December 2026.</small></div>
    </div>
  );
}

function Alone({ t }: { t: number }) {
  const from = when('alone') - 0.38, second = when('alone', 'simple') - 0.15, marks = when('alone', 'changed') - 0.05, own = CLEAN.reduce((n, x) => n + (claude as unknown as Answers).replies[x.id].answer.fixes.length, 0), all = CLEAN.reduce((n, x) => n + changed(x.id).length, 0), shown = Math.floor(part(t, marks, 1.1) * all);
  let n = 0;
  // The first row comes straight from the 20 talks, the second one from below.
  const row = (y: number, start: number, title: ReactNode, wrong: boolean) => (
    <div className="layer" style={{ transform: wrong ? move(0, 700 * (1 - arrive(t, start, 0.65))) : undefined }}>
      <h2 style={{ top: y, opacity: r(part(t, start + 0.3, 0.2)) }}>{title}</h2>
      {CLEAN.map((x, i) => { const b = box(80 + i * 362, y + 62, 346, 322), before = place(talks.indexOf(x)), p = wrong ? 1 : travel(t, start, 0.6); return <p key={x.id} className="paper talk large" style={at(b, { transformOrigin: '0 0', transform: move((before.x - b.x) * (1 - p), (before.y - b.y) * (1 - p), mix(before.w / b.w, 1, p)) })}>{wrong ? cut(x.said, changed(x.id)).map((c, k) => { if (c.mark < 0) return c.text; const mine = n++; return <mark key={k} className={mine < shown ? 'off' : ''}>{c.text}</mark>; }) : x.said}</p>; })}
      <div className="score small" style={{ left: 1560, top: y + 88, opacity: r(part(t, start + 0.35, 0.2)) }}><b className="mono">{wrong ? shown : own}</b><p>good sentences changed</p></div>
    </div>
  );
  return <div className="shot" style={{ transform: move(0, push(t)) }}>{row(50, from, <><Logo size={40} /> Learn With Your Agent</>, false)}{t > second && row(488, second, <>“Correct my English”</>, true)}</div>;
}

/* ---------- 8. the end ---------- */

function End({ t }: { t: number }) {
  const from = when('end') - 0.45, links = when('end', 'free') - 0.1;
  return (
    <div className="shot blank" style={{ clipPath: `inset(${r(100 - 100 * travel(t, from - 0.1, 0.5))}% 0 0 0)` }}>
      <Strips t={t} from={from + 0.1} level={time => talking(time)} />
      <Name t={t} from={from + 0.6}>
        <p className="free" style={{ opacity: r(arrive(t, links, 0.4)) }}>Free and open source</p>
        <p className="link" style={{ opacity: r(arrive(t, links + 0.25, 0.4)) }}><b>{SITE}</b><br />{CODE}</p>
      </Name>
      {!tall && <div className="paper qr-card" style={at(box(1230, 214, 520, 520), { transform: `scale(${r(land(t, links + 0.3, 0.5))})`, opacity: r(part(t, links + 0.3, 0.1)) })}><QrCode text={`https://${SITE}`} /></div>}
    </div>
  );
}

/* ---------- still pictures ---------- */

/** On top of the README: the app on a computer and on a phone, and something to press. */
const Readme = () => (
  <div className="shot blank">
    <div className="window" style={at(box(110, 96, 1330, 877))}><p className="bar"><i /><i /><i /></p><img src={desk} alt="" /></div>
    <div className="phone" style={at(box(1340, 150, 420, 876))}><img src={phone} alt="" /></div>
    <p className="press"><Icon name="play" size={44} />Watch the demo<small className="mono">{clock(Math.round(track.seconds))}</small></p>
  </div>
);
/** What people see when somebody sends them a link to the website: 1200 x 630. */
const Link = () => (
  <div className="shot blank link-card">
    <p className="brand"><Logo size={58} />Learn With Your Agent</p>
    <h1>Speak English at work, with the AI agent you already have</h1>
    <p className="bubble red">down <mark className="off">since</mark> nine <mark className="off">until</mark> ten</p>
    <p className="bubble blue">down <mark className="good">from</mark> nine <mark className="good">to</mark> ten</p>
  </div>
);

/* ---------- the whole film ---------- */

/** Which part is on screen. Two of them overlap while one hands over to the next. */
const shots = (): [from: number, to: number, Shot: (p: { t: number }) => ReactNode][] => [
  [0, when('write') + 0.13, p => <Meeting {...p} />],
  [when('write') - 0.1, (tall ? agentFrom() : when('cards') - 0.2) + 0.02, Writing],
  ...(tall ? [] : [[when('cards') - 0.2, agentFrom() + 0.02, Flashcards]] as [number, number, typeof Flashcards][]),
  [agentFrom(), tall ? when('explain') : lessonFrom() + 0.45, Agent],
  ...(tall ? [] : [[lessonFrom(), when('explain') + 0.05, LessonShot]] as [number, number, typeof LessonShot][]),
  [when('explain') - 0.4, when('fixed') + 0.4, Speaking],
  [when('fixed') - 0.1, tall ? when('right') : when('shadow') + 0.33, Fixed],
  ...(tall ? [] : [[when('shadow') - 0.05, when('card') + 0.3, Shadowing], [when('card') - 0.05, when('computer'), Card], [when('computer') - 0.35, when('test'), Runs], [when('test') - 0.35, when('alone') + 0.05, Tested], [when('alone') - 0.38, when('ask-again'), Alone]] as [number, number, typeof Card][]),
  [back(), when('end') + 0.1, p => <Meeting {...p} again />],
  [when('end') - 0.55, 1e4, End],
];
/** These lines are already written in the picture. */
const IN_PICTURE = ['freeze', 'wrong', 'model', 'repeat', 'right', 'end'];

function Film({ t }: { t: number }) {
  const list = useMemo(shots, []), words = useMemo(() => phrases(track, tall ? 34 : 48).filter(p => !IN_PICTURE.includes(p.id)), []), now = words.find(p => t >= p.start && t < p.end);
  return <>{list.map(([from, to, Shot], i) => t >= from && t < to && <Shot key={i} t={t} />)}<Tape t={t} />{now && <p className="caption" data-high={now.id === 'end'}><span>{now.text}</span></p>}</>;
}

/** What moves on screen makes a quiet sound, one picture later. */
function sounds(): Sound[] {
  const keys = (from: number, seconds: number, each: number): Sound[] => Array.from({ length: Math.floor(seconds / each) }, (_, i) => ({ at: from + i * each + (Math.sin(i * 7.3) + 1) * each * 0.2, kind: 'key' })), one = (kind: Sound['kind'], ...times: number[]): Sound[] => times.map(x => ({ at: x, kind }));
  const typing = when('write', 'then') - when('write');
  return [
    ...keys(when('write'), typing * 0.82, 0.075), ...one('slide', when('write', 'then'), when('write') - 0.35, agentFrom() + 0.1, when('end') - 0.5),
    ...one('pop', when('coach', 'the'), when('coach', 'into') + 0.2, when('fixed', 'comes')), ...one('tap', when('explain', tall ? 'something' : 'the') + 0.1), ...one('chime', when('end') + 0.15),
    ...(tall ? [] : [
      ...one('tap', ...PAIRS.map((_, i) => when('cards') - 0.2 + i * 0.24 + 0.36)), ...one('slide', burst(), lessonFrom(), when('lesson', 'draws'), when('website') - 0.2), ...keys(when('lesson', 'your') + 0.25, when('lesson', 'draws') - when('lesson', 'your') - 0.4, 0.07),
      ...one('tap', ...[1, 2, 3, 4].map(i => when('card', 'comes') + 0.25 + i * 0.44)), ...one('pop', when('computer', 'starts') - 0.1, when('website', 'and') + 0.15, when('website', 'opens') + 0.3), ...keys(when('computer', 'starts') + 0.15, 0.7, 0.07),
      ...one('slide', when('test') - 0.25, when('alone') - 0.25, when('alone', 'simple') - 0.1), ...one('pop', when('test', 'claude') + 1.05),
    ]),
  ];
}

const root = createRoot(document.getElementById('film')!);
let last = '';
window.demo = {
  start: async (voices, portrait) => {
    track = voices; tall = portrait; [W, H] = tall ? [1080, 1920] : [1920, 1080];
    document.documentElement.dataset.shape = tall ? 'tall' : 'wide';
    await Promise.all([document.fonts.load('600 40px "Inter Variable"'), document.fonts.load('italic 400 20px "Inter Variable"'), ...[desk, phone].map(src => { const i = new Image(); i.src = src; return i.decode(); })]);
    window.demo.draw(0);
    return sounds();
  },
  picture: name => flushSync(() => root.render(name === 'link' ? <Link /> : <Readme />)),
  // Says whether anything changed since the last picture, so a still moment costs nothing.
  draw: t => { flushSync(() => root.render(<Film t={t} />)); const now = document.getElementById('film')!.innerHTML, changed = now !== last; last = now; return changed; },
};
