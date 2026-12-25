import { useCallback, useEffect, useRef, useState } from 'react';
import { turnSeconds, type Mark } from '../../shared/cues.ts';
import { LOOKS, type Lesson, type Look } from '../../shared/schema.ts';
import { api } from '../lib/api.ts';
import { useApp, useKeys } from '../lib/app.tsx';
import { guessMarks, lineAudio, prepare, say, stopSaying } from '../lib/say.ts';
import { Stage } from './Stage.tsx';
import { Button, Choice, Icon } from './ui.tsx';

const RATES = [0.75, 0.9, 1, 1.15];
export const LOOK_NAMES: Record<Look, string> = { text: 'Text', cartoon: 'Cartoon', '3d': '3D' };

export function LessonPlayer({ lesson, onEnd }: { lesson: Lesson; onEnd?: () => void }) {
  const { state, refresh } = useApp(), lang = state.profile?.target.code ?? 'en-US', [look, setLook] = useState(state.settings.look);
  const [scene, setScene] = useState(0), [t, setT] = useState(0), [playing, setPlaying] = useState(false), [marks, setMarks] = useState<Mark[]>([]), [turn, setTurn] = useState<number | null>(null);
  const [rate, setRate] = useState(state.settings.rate), [ended, setEnded] = useState(false), [waiting, setWaiting] = useState(false);
  const run = useRef(0), position = useRef(0), end = useRef(onEnd);
  end.current = onEnd;

  // Captions for the scene on screen, even before the first play.
  useEffect(() => {
    let on = true;
    const text = lesson.scenes[scene].say;
    setMarks(guessMarks(text));
    void lineAudio(text).then(a => { if (on && a.marks.length) setMarks(a.marks); });
    return () => { on = false; };
  }, [lesson, scene]);
  useEffect(() => { prepare(lesson.scenes.map(s => s.say)); return () => { run.current++; stopSaying(); }; }, [lesson]);

  const play = useCallback(async (from: number, at = 0) => {
    const id = ++run.current, live = () => run.current === id;
    setPlaying(true); setEnded(false);
    for (let i = from; i < lesson.scenes.length; i++) {
      const s = lesson.scenes[i], start = i === from ? at : 0;
      setScene(i); setT(start); setTurn(null); setWaiting(true);
      await say(s.say, { lang, rate, from: start, patience: 25_000, onStart: () => { if (live()) setWaiting(false); }, onTime: x => { if (live()) { position.current = x; setT(x); } } }).done;
      if (!live()) return;
      setWaiting(false); setT(1e4); position.current = 0; // everything in the scene is visible now
      if (turnSeconds(s)) await countdown(turnSeconds(s), p => { if (live()) setTurn(p); }, live);
      else await countdown(0.45, () => {}, live);
      if (!live()) return;
    }
    setTurn(null); setPlaying(false); setEnded(true); end.current?.();
  }, [lesson, lang, rate]);

  const pause = () => { run.current++; stopSaying(); setPlaying(false); setTurn(null); setWaiting(false); };
  const toggle = () => { if (playing) pause(); else void play(ended ? 0 : scene, ended ? 0 : position.current); };
  const jump = (i: number) => { const to = Math.min(lesson.scenes.length - 1, Math.max(0, i)); position.current = 0; if (playing) { stopSaying(); void play(to); } else { setScene(to); setT(1e4); setEnded(false); } }; // a scene you only look at is complete
  const speed = () => { pause(); setRate(RATES[(RATES.indexOf(RATES.reduce((a, b) => Math.abs(b - rate) < Math.abs(a - rate) ? b : a)) + 1) % RATES.length]); };
  useKeys({ ' ': toggle, ArrowRight: () => jump(scene + 1), ArrowLeft: () => jump(scene - 1) });

  /** The choice is kept for every lesson. If it cannot be saved it still holds for this one. */
  const restyle = (to: Look) => { setLook(to); void api('/settings', { method: 'PUT', json: { look: to } }).then(refresh, () => {}); };

  const fresh = !playing && t === 0 && scene === 0;
  return (
    <div className="player">
      <div className="player-screen" onClick={toggle}>
        <Stage look={look} lesson={lesson} scene={scene} t={fresh ? 1e4 : t} marks={marks} turn={turn} />
        {waiting && <span className="player-wait">Preparing the voice...</span>}
        {(fresh || ended) && <span className="player-play" aria-hidden="true"><Icon name="play" size={34} /></span>}
      </div>
      <div className="player-bar">
        <Button small look="line" icon={playing ? 'pause' : 'play'} onClick={toggle}>{playing ? 'Pause' : ended ? 'Watch again' : 'Play'}</Button>
        <div className="player-scenes">
          {lesson.scenes.map((s, i) => <button type="button" key={i} data-on={i === scene} data-past={i < scene} aria-label={`Scene ${i + 1}: ${s.heading}`} title={s.heading} onClick={() => jump(i)} />)}
        </div>
        <Button small look="plain" className="mono" onClick={speed} aria-label={`Speed ${rate}`}>{rate}x</Button>
        <Choice label="Style of the lesson" look="bar" value={look} onChange={restyle} options={LOOKS.map(value => ({ value, label: LOOK_NAMES[value] }))} />
      </div>
    </div>
  );
}

function countdown(seconds: number, onStep: (p: number) => void, live: () => boolean) {
  return new Promise<void>(resolve => {
    const began = performance.now();
    const step = () => { const p = (performance.now() - began) / 1000 / seconds; if (p >= 1 || !live()) return resolve(); onStep(p); requestAnimationFrame(step); };
    step();
  });
}
