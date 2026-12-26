// One frame of a lesson. It depends only on its props, so the player and the video export draw the same thing.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { itemCues, type Mark } from '../../shared/cues.ts';
import * as i18n from '../../shared/i18n.ts';
import type { Lesson, Look } from '../../shared/schema.ts';
import { gapOf, wordsOf } from '../../shared/text.ts';
import type { Spot } from '../cast/acting.ts';
import { Cast } from '../cast/Cast.tsx';

const ease = (t: number, at: number, length = 0.45) => { const p = Math.min(1, Math.max(0, (t - at) / length)); return 1 - (1 - p) ** 3; };
const rise = (t: number, at: number): CSSProperties => { const p = ease(t, at); return { opacity: round(p), transform: p === 1 ? undefined : `translateY(${round((1 - p) * 1.6)}em)` }; };
const round = (n: number) => Math.round(n * 100) / 100;

export type StageProps = {
  lesson: Lesson; scene: number; /** seconds in this scene */ t: number; marks: Mark[]; /** 0 to 1 while it is your turn to speak */ turn?: number | null;
  look?: Look; /** only for videos: seconds since the lesson began */ clock?: number;
};

export function Stage({ lesson, scene: index, t, marks, turn = null, look = 'text', clock }: StageProps) {
  const scene = lesson.scenes[index], cues = useMemo(() => itemCues(scene, marks), [scene, marks]);
  const current = cues.items.reduce((last, at, i) => (t >= at ? i : last), -1);
  const caption = marks.findLast(m => t >= m.start - 0.05) ?? marks[0], cast = look !== 'text', { box, spots, height } = useFit(scene, look), asked = cast && scene.kind === 'title' ? spoken(scene.heading) : null;
  return (
    <div className="stage" dir="auto" data-kind={scene.kind} data-cast={cast} data-long={(asked?.words ?? scene.heading).length > 34}>
      {cast && height > 0 && <Cast look={look} name={lesson.title} clock={clock} moment={{ scene, cues, marks, t, turn, spots, height }} />}
      <div className="stage-in" ref={box}>
        <header style={index === 0 ? undefined : rise(t, 0)}> {/* the first frame is also the cover, so it is never empty */}
          {scene.kind === 'title' && !cast && <StageMark t={t} />}
          {asked ? <><p className="stage-who">{asked.who}</p><h3 className="stage-bubble">{asked.words}</h3></> : <h3>{scene.heading.replace(/^[“"]([^“”"]*)[”"]$/, '$1')}</h3>}
        </header>

        {scene.kind === 'title' && scene.items.length > 0 && <ul className="stage-tags">{scene.items.map((x, i) => <li key={i} style={rise(t, cues.items[i])}>{x}</li>)}</ul>}
        {(scene.kind === 'points' || scene.kind === 'recap') && (
          <ul className="stage-points">
            {scene.items.map((x, i) => <li key={i} data-spot data-now={i === current} style={rise(t, cues.items[i])}><i style={{ transform: `scaleX(${round(ease(t, cues.items[i], 0.6))})` }} /><span>{x}</span></li>)}
          </ul>
        )}
        {scene.kind === 'flow' && (
          <ol className="stage-flow" style={{ '--flow': flowSize(scene.items) } as CSSProperties}>
            {scene.items.map((x, i) => <li key={i} data-spot data-now={i === current} data-past={i < current}><i style={{ transform: `scaleX(${round(ease(t, cues.items[i], 0.7))})` }} /><b>{i + 1}</b><span>{x}</span></li>)}
          </ol>
        )}
        {scene.kind === 'compare' && (
          <div className="stage-compare">
            {[scene.items, scene.right].map((side, s) => (
              <section key={s}>
                <h4 data-spot data-now={cues.split === null ? s === 1 : (t >= cues.split) === (s === 1)} style={rise(t, 0.2 + s * 0.2)}><span>{scene.labels[s] ?? ''}</span></h4>
                <ul>{side.map((x, i) => <li key={i} style={rise(t, (s ? cues.right : cues.items)[i])}>{x}</li>)}</ul>
              </section>
            ))}
          </div>
        )}
        {scene.kind === 'code' && <pre className="stage-code">{scene.items.map((x, i) => <code key={i} data-spot data-now={i === current} style={rise(t, cues.items[i])}><span>{x || ' '}</span></code>)}</pre>}
        {scene.kind === 'quote' && scene.items.length > 0 && <p className="stage-note" style={rise(t, cues.items[0])}>{scene.items.join(' · ')}</p>}
      </div>

      <footer>
        {turn === null
          ? caption && <Caption mark={caption} t={t} />
          : <p className="stage-turn"><strong dir="auto">{i18n.t('Your turn. Say it out loud.')}</strong><i><b style={{ transform: `scaleX(${round(turn)})` }} /></i></p>}
        <div className="stage-track" aria-hidden="true">{lesson.scenes.map((_, i) => <i key={i} data-on={i <= index} />)}</div>
      </footer>
    </div>
  );
}

/** A heading such as: A teammate asks: “What is RAG?” */
function spoken(heading: string) {
  const m = heading.match(/^(?:(.+?):\s*)?[“"«„「](.+)[”"»“」]$/) ?? heading.match(/^(.*\basks):\s*(.+)$/);
  return m && { who: m[1] ?? '', words: m[2][0].toUpperCase() + m[2].slice(1) };
}

/** An agent can write more than fits. The text above the caption then gets smaller, step by step, until it does.
    Then it notes where each line ended up, because the coach points at them. */
function useFit(scene: Lesson['scenes'][number], look: Look) {
  const box = useRef<HTMLDivElement>(null), [where, setWhere] = useState<{ spots: Spot[]; height: number }>({ spots: [], height: 0 });
  useLayoutEffect(() => {
    const el = box.current!, frame = el.parentElement!, fits = () => ([...el.children] as HTMLElement[]) // offsets, because these ignore the entrance movement
      .every(x => x.offsetTop >= el.offsetTop && x.offsetTop + x.offsetHeight <= el.offsetTop + el.offsetHeight + 1 && x.scrollWidth <= x.clientWidth + 1);
    const fit = () => {
      for (let size = 1; size >= 0.4; size -= 0.04) { el.style.setProperty('--fit', String(round(size))); if (fits()) break; }
      if (look === 'text') return;
      const unit = 100 / frame.clientWidth, seen = frame.getBoundingClientRect(); // the stage may be drawn larger or smaller than it is
      const spots = [...el.querySelectorAll<HTMLElement>('[data-spot]')].map(x => ({ x: round((Math.max(...[...x.querySelector('span')!.getClientRects()].map(r => r.right)) - seen.left) * 100 / seen.width), y: round((x.offsetTop + x.offsetHeight / 2) * unit) }));
      const next = { spots, height: round(frame.clientHeight * unit) };
      setWhere(old => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    fit();
    void document.fonts.ready.then(fit);
    const watch = new ResizeObserver(fit); // turning a phone, or a caption that needs one more line
    watch.observe(el);
    return () => watch.disconnect();
  }, [scene, look]);
  return { box, ...where };
}

/** Steps share the width, so the longest word decides how big the text can be (in hundredths of the frame width). */
function flowSize(items: string[]) {
  const column = (86 - 1.2 * (items.length - 1)) / items.length - 2.4, longest = Math.max(5, ...items.flatMap(x => x.split(/\s+/)).map(w => w.length));
  return round(Math.min(3.4, column / (longest * 0.6)));
}

function Caption({ mark, t }: { mark: Mark; t: number }) {
  const words = wordsOf(mark.text), gap = gapOf(mark.text), letters = words.reduce((n, w) => n + w.length + 1, 0), said = (t - mark.start) / Math.max(0.1, mark.end - mark.start) * letters;
  let at = 0;
  return <p className="stage-caption">{words.map((w, i) => { const on = at <= said; at += w.length + 1; return <span key={i} data-on={on}>{w}{gap}</span>; })}</p>;
}

/** The logo as an opening gesture: the first voice, then yours, a moment later. */
const StageMark = ({ t }: { t: number }) => (
  <div className="stage-mark" aria-hidden="true"><i style={{ transform: `scaleX(${round(ease(t, 0, 0.8))})` }} /><i style={{ transform: `scaleX(${round(ease(t, 0.35, 0.8))})` }} /></div>
);
