import { useEffect, useRef, useState } from 'react';
import { useApp, useKeys } from '../lib/app.tsx';
import { useRecorder, type Take } from '../lib/recorder.ts';
import { LiveTape } from './tape.tsx';
import { Button, clock, Icon, Key } from './ui.tsx';

/** Short openers that buy time. They show up only when the learner goes silent. */
const RESCUE = ['The main point is...', 'Let me put it another way.', 'What I mean is...', 'For example,...', 'So, in short,...', 'Let me think about that for a second.'];

/** For a phone or a computer without a microphone: the learner still speaks, then writes down what they said. */
const SPOKEN_ONLY: Take = { blob: new Blob(), url: '', seconds: 0, spoken: 0, pauses: 0, transcript: '', heard: true };

export function RecordPanel({ seconds, onTake, starters, label = 'Start talking', autoStop }: { seconds: number; onTake: (take: Take) => void; starters?: string[]; label?: string; autoStop?: boolean }) {
  const { state } = useApp(), lang = state.profile?.target.code ?? 'en-US';
  const rec = useRecorder({ lang, settings: state.settings, voice: state.voice }), on = rec.status === 'recording', left = seconds - rec.elapsed;
  const lines = starters?.length ? starters : lang.startsWith('en') ? RESCUE : [], [line, setLine] = useState(0);
  const stuck = on && (rec.silent > 2.5 || rec.waiting > 4) && lines.length > 0;
  useEffect(() => { if (stuck) setLine(n => n + 1); }, [stuck]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (on) box.current?.scrollIntoView({ block: 'nearest' }); }, [on]); // on a phone the button may sit half under the bar

  const toggle = async () => { if (on) { const take = await rec.stop(); if (take) onTake(take); } else if (rec.status === 'idle') await rec.start(); };
  useEffect(() => { if (on && autoStop && left <= 0) void toggle(); }, [on, autoStop, left <= 0]);
  useKeys({ ' ': () => void toggle(), Escape: on && rec.cancel });

  return (
    <div className="record" data-on={on} ref={box}>
      <p className="record-time mono">{clock(rec.elapsed)}<small> of {clock(seconds)}</small></p>
      <LiveTape level={rec.level} active={on} />
      <p className="record-help" aria-live="polite">
        {stuck ? <>Stuck? Say: <strong>{lines[line % lines.length]}</strong></>
          : on ? (left < 0 && !autoStop ? 'Good length. Finish your sentence and stop.' : 'Keep going. Mistakes are fine, silence is not.')
          : rec.status === 'working' ? 'Writing down what you said...' : <span className="no-touch">Press <Key>Space</Key> to start and to stop.</span>}
      </p>
      <div className="record-row">
        <button type="button" className="shutter" data-on={on} disabled={rec.status === 'starting' || rec.status === 'working'} onClick={() => void toggle()}><i aria-hidden="true" />{on ? 'Stop' : label}</button>
        {on && <Button small look="plain" onClick={rec.cancel}>Discard</Button>}
      </div>
      {rec.error && <div className="problem" role="alert"><p>{rec.error}</p><Button small look="line" onClick={() => onTake(SPOKEN_ONLY)}>Say it now, then type it</Button></div>}
      {!rec.transcribes && !on && <p className="hint"><Icon name="mic" size={15} /> This browser cannot write down speech. Record anyway, then type a short version{matchMedia('(pointer: coarse)').matches ? ', or let the microphone key of your keyboard write it' : ''}.</p>}
    </div>
  );
}
