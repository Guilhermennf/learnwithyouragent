// Shadowing: hear a line, say it right after (or along with it), see which words came through.
import { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n.ts';
import { compareSpoken, gapOf, type HeardWord } from '../../shared/text.ts';
import { api } from '../lib/api.ts';
import { useApp, useKeys, useSaid } from '../lib/app.tsx';
import { useRecorder, type Take } from '../lib/recorder.ts';
import { guessMarks, lineAudio, playUrl, prepare, say, stopSaying } from '../lib/say.ts';
import { LiveTape } from './tape.tsx';
import { Button, Choice, Icon, Key, Speed } from './ui.tsx';

export type Line = { text: string; tip?: string };
type Result = { take: Take; words: HeardWord[] | null; score: number };
const GOAL = 3;

export function Shadower({ lines, topicId = null, sessionId = null, playModel }: { lines: Line[]; topicId?: string | null; sessionId?: string | null; playModel?: (i: number, rate: number) => { done: Promise<void>; stop: () => void } }) {
  const { state } = useApp(), lang = state.profile?.target.code ?? 'en-US', said = useSaid();
  const rec = useRecorder({ lang, settings: state.settings, voice: state.voice });
  const [i, setI] = useState(0), [mode, setMode] = useState<'echo' | 'along'>('echo'), [rate, setRate] = useState(state.settings.rate), [phase, setPhase] = useState<'idle' | 'loading' | 'model' | 'you' | 'checking'>('idle');
  const [results, setResults] = useState<Record<number, Result[]>>({}), [note, setNote] = useState(''), run = useRef(0), alongUntil = useRef(0), clip = useRef<(() => void) | null>(null);
  const line = lines[Math.min(i, lines.length - 1)], mine = results[i] ?? [], last = mine.at(-1), recording = rec.status === 'recording';
  const length = guessMarks(line.text).at(-1)?.end ?? 4;

  useEffect(() => { if (!playModel) prepare(lines.map(l => l.text)); }, [lines, playModel]);
  useEffect(() => () => { run.current++; stopSaying(); }, []);

  const playClip = (speed: number) => { const p = playModel!(i, speed); clip.current = p.stop; return p; };
  /** Plays the line and shows it as playing. A new line may need a moment before the voice is ready. */
  const model = (speed = rate) => {
    if (playModel) { setPhase('model'); return playClip(speed); }
    setPhase('loading');
    return say(line.text, { lang, rate: speed, onStart: () => setPhase(p => (p === 'loading' ? 'model' : p)) });
  };
  const reset = () => { run.current++; stopSaying(); clip.current?.(); clip.current = null; rec.cancel(); setPhase('idle'); setNote(''); };
  const move = (to: number) => { if (to < 0 || to >= lines.length) return; reset(); setI(to); };

  const listen = async () => { reset(); const id = run.current; await model().done; if (run.current === id) setPhase('idle'); };
  const start = async () => {
    reset();
    const id = run.current;
    alongUntil.current = 0;
    if (mode === 'echo') { await model().done; if (run.current !== id) return; setPhase('you'); await rec.start(); }
    else {
      if (!playModel) { setPhase('loading'); await lineAudio(line.text); if (run.current !== id) return; }
      setPhase('you'); await rec.start(); // the microphone first, so no word is lost
      if (run.current !== id) return;
      await (playModel ? playClip(rate) : say(line.text, { lang, rate })).done;
      alongUntil.current = performance.now() + 900;
    }
  };
  const finish = async () => {
    setPhase('checking');
    const take = await rec.stop();
    if (!take) return setPhase('idle');
    setPhase('idle');
    if (!take.heard) return setNote(t('Nothing came through. Check that the right microphone is on, then try again.'));
    const check = take.transcript ? compareSpoken(line.text, take.transcript) : null;
    setResults(r => ({ ...r, [i]: [...(r[i] ?? []), { take, words: check?.words ?? null, score: check?.score ?? 0 }] }));
    void api('/talks', { json: { topicId, sessionId, mode: 'shadow', prompt: line.text.slice(0, 1000), round: 1, seconds: take.seconds, spoken: take.spoken, pauses: take.pauses, transcript: take.transcript } }).catch(() => {});
  };
  const cancel = () => { reset(); };

  // Stop by itself when the learner has finished the sentence.
  useEffect(() => {
    if (!recording) return;
    const done = mode === 'along' ? alongUntil.current > 0 && performance.now() > alongUntil.current : rec.silent > 1.3 || rec.elapsed > length * 2.5 + 6;
    if (done) void finish();
  }, [recording, rec.elapsed]);

  const both = async () => {
    if (!last) return;
    reset();
    const id = run.current;
    await model(1).done;
    if (run.current === id && last.take.url) await playUrl(last.take.url).done;
    if (run.current === id) setPhase('idle');
  };
  const main = () => (recording ? void finish() : phase === 'idle' ? void start() : cancel());
  useKeys({ ' ': main, r: () => void listen(), b: () => void both(), ArrowRight: () => move(i + 1), ArrowLeft: () => move(i - 1) });

  const missed = last?.words?.filter(w => !w.ok) ?? [];
  return (
    <section className="shadower" data-phase={phase}>
      <div className="shadower-top">
        <Choice label={t('How to shadow')} look="bar" value={mode} onChange={m => { reset(); setMode(m); }} options={[{ value: 'echo', label: t('After the voice') }, { value: 'along', label: t('With the voice') }]} />
        <Speed rate={rate} onChange={r => { reset(); setRate(r); }} />
      </div>

      <div className="tracks">
        <p className="track-model" data-on={phase === 'model' || (phase === 'you' && mode === 'along')}><span {...said}>{line.text}</span></p>
        <div className="track-you" data-on={recording}>
          {recording || phase === 'checking' ? <LiveTape level={rec.level} active={recording} />
            : last?.words ? <p {...said}>{last.words.map((w, k) => <span key={k} data-ok={w.ok}>{w.word}{gapOf(line.text)}</span>)}</p>
            : last ? <p className="quiet">{t('Recorded. Compare the two by ear.')}</p>
            : <p className="quiet">{mode === 'along' ? t('Headphones on. Speak at the same time as the voice.') : t('Your voice goes here.')}</p>}
        </div>
      </div>

      <p className="shadower-note" aria-live="polite" dir="auto">
        {note || (phase === 'loading' ? t('Preparing the voice...') : phase === 'model' ? t('Listen.') : phase === 'you' ? t('Now you. Copy the rhythm, not only the words.') : phase === 'checking' ? t('Checking your words...')
          : last?.words ? (!missed.length ? t('Every word came through.') : last.score < 0.4 ? t('That sounded like a different sentence. Hear it once more, then try again.') : t('{count} words did not come through. Say them a little slower.', { count: missed.length }))
          : line.tip || t('Listen first, then say it.'))}
      </p>
      {phase === 'idle' && !note && missed.length > 0 && <p className="hint">{t('Heard:')} <bdi>{last!.take.transcript.slice(0, 200)}</bdi></p>}

      <div className="shadower-actions">
        <Button look={recording || phase === 'idle' ? 'voice' : 'line'} icon={recording ? 'stop' : phase === 'idle' ? 'mic' : 'close'} disabled={phase === 'checking'} onClick={main}>{recording ? t('Done') : phase === 'idle' ? (mine.length ? t('Again') : t('Shadow it')) : t('Cancel')}</Button>
        <Button look="line" icon="play" onClick={() => void listen()}>{t('Hear it')}</Button>
        <Button look="line" icon="headphones" disabled={!last?.take.url} onClick={() => void both()}>{t('Compare')}</Button>
        <span className="takes" aria-label={t('{n} of {all} tries', { n: mine.length, all: GOAL })}>{Array.from({ length: Math.max(GOAL, mine.length) }, (_, k) => <i key={k} data-on={k < mine.length} data-good={(mine[k]?.score ?? 0) >= 0.9} />)}</span>
      </div>
      {rec.error && <p className="problem" role="alert">{rec.error}</p>}

      <nav className="shadower-lines" aria-label={t('Sentences')}>
        <Button small look="line" icon="back" aria-label={t('Previous sentence')} disabled={i === 0} onClick={() => move(i - 1)} />
        <span className="mono">{t('{n} of {all}', { n: i + 1, all: lines.length })}</span>
        <Button small look={mine.length >= GOAL && i < lines.length - 1 ? 'solid' : 'line'} icon="next" aria-label={t('Next sentence')} disabled={i >= lines.length - 1} onClick={() => move(i + 1)} />
        <p className="hint keys"><Key>{t('Space')}</Key> {t('Shadow it')} <Key>R</Key> {t('Hear it')} <Key>B</Key> {t('Compare')} <Key>→</Key> {t('Next sentence')}</p>
      </nav>
    </section>
  );
}

export const HeadphoneNote = () => <p className="hint"><Icon name="headphones" size={15} /> {t('Headphones keep the other voice out of your recording.')}</p>;
