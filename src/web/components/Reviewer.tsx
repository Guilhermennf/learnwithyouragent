// Flashcards you answer out loud. The front is a situation, the answer is the sentence you would say.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, QueueCard } from '../../shared/schema.ts';
import { compareSpoken, type HeardWord } from '../../shared/text.ts';
import { api } from '../lib/api.ts';
import { useApp, useKeys } from '../lib/app.tsx';
import { useRecorder } from '../lib/recorder.ts';
import { prepare, say, stopSaying } from '../lib/say.ts';
import { CardSheet } from './CardSheet.tsx';
import { LiveTape } from './tape.tsx';
import { Button, Key, plural } from './ui.tsx';

const GRADES = [
  { grade: 1, label: "Couldn't say it" }, { grade: 2, label: 'Slow or broken' }, { grade: 3, label: 'Said it' }, { grade: 4, label: 'Automatic' },
] as const;
/** Once a sentence is solid, the gapped hint goes away and only the situation is left. */
const HINT_UNTIL = 14;

const spokenPart = (c: Card) => (c.kind === 'say' ? c.back : c.kind === 'cloze' ? c.back.split('\n')[0] : c.back).slice(0, 400);

export function Reviewer({ limit = 30, onDone, doneLabel = 'Done' }: { limit?: number; onDone?: () => void; doneLabel?: string }) {
  const { state, refresh } = useApp(), lang = state.profile?.target.code ?? 'en-US';
  const rec = useRecorder({ lang, settings: state.settings, voice: state.voice });
  const [queue, setQueue] = useState<QueueCard[] | null>(null), [open, setOpen] = useState(false), [hint, setHint] = useState(false), [heard, setHeard] = useState<HeardWord[] | null>(null), [count, setCount] = useState(0), [editing, setEditing] = useState(false);
  const shown = useRef(Date.now()), busy = useRef(false), card = queue?.[0] ?? null, recording = rec.status === 'recording';

  const load = useCallback(async () => { setQueue(await api<QueueCard[]>(`/review?limit=${limit}`)); }, [limit]);
  useEffect(() => { void load(); return stopSaying; }, [load]);
  useEffect(() => { shown.current = Date.now(); setOpen(false); setHint(false); setHeard(null); if (card) prepare([spokenPart(card)]); }, [card?.id, count]);

  const play = () => { if (card) void say(spokenPart(card), { lang, rate: state.settings.rate }); };
  const reveal = async () => {
    if (!card || open) return;
    const take = recording ? await rec.stop() : null;
    setOpen(true);
    if (take?.transcript) setHeard(compareSpoken(spokenPart(card), take.transcript).words);
    if (take && take.spoken > 0.5) void api('/talks', { json: { topicId: card.topicId, sessionId: null, mode: 'shadow', prompt: card.back.slice(0, 1000), round: 1, seconds: take.seconds, spoken: take.spoken, pauses: take.pauses, transcript: take.transcript } }).catch(() => {});
    play();
  };
  const grade = async (g: number) => {
    if (!card || !open || busy.current) return;
    busy.current = true;
    stopSaying();
    try {
      await api(`/review/${card.id}`, { json: { grade: g, ms: Date.now() - shown.current } });
      setCount(n => n + 1);
      const rest = queue!.slice(1);
      if (rest.length) setQueue(rest); else { await load(); void refresh(); } // cards you just failed come back here
    } finally { busy.current = false; }
  };
  const undo = async () => { stopSaying(); if (await api('/review/undo', { method: 'POST' }).catch(() => null)) { setCount(n => Math.max(0, n - 1)); await load(); } };
  const mic = () => (recording ? void reveal() : rec.status === 'idle' && !open && void rec.start());

  useKeys({ ' ': () => (open ? play() : void reveal()), Enter: () => !open && void reveal(), m: mic, r: open && play, h: () => setHint(true), u: () => void undo(), 1: () => void grade(1), 2: () => void grade(2), 3: () => void grade(3), 4: () => void grade(4) });

  if (!queue) return <p className="quiet">Getting your cards...</p>;
  if (!card) return (
    <div className="review-done">
      <h2>{count ? `${plural(count, 'answer')}, all done.` : 'Nothing to review right now.'}</h2>
      <p>{count ? 'The next ones come back when you are about to forget them.' : 'New cards come from your own talks, lessons and Anki.'}</p>
      <div className="row">{onDone && <Button icon="next" onClick={onDone}>{doneLabel}</Button>}{count > 0 && <Button look="plain" icon="undo" onClick={() => void undo()}>Undo last</Button>}</div>
    </div>
  );

  const easyHint = card.kind === 'say' && card.hint && (hint || card.stability < HINT_UNTIL);
  return (
    <div className="review">
      <div className="review-bar"><span className="mono">{plural(queue.length, 'card')} left</span><span><Button small look="plain" icon="undo" disabled={!count} onClick={() => void undo()}>Undo</Button><Button small look="plain" onClick={() => setEditing(true)}>Edit</Button></span></div>
      <article className="flash" data-kind={card.kind} data-open={open}>
        <p className={card.kind === 'say' ? 'flash-when' : 'flash-front'}>{card.front}</p>
        {!open && card.kind === 'say' && (easyHint ? <Gapped text={card.hint} /> : <Button small look="plain" onClick={() => setHint(true)}>Show a hint</Button>)}
        {open && (
          <div className="flash-back">
            <p className="flash-answer">{card.kind === 'say' || heard ? (heard ?? card.back.split(/\s+/).map(word => ({ word, ok: true }))).map((w, i) => <span key={i} data-ok={w.ok}>{w.word} </span>) : card.back}</p>
            {card.said && <p className="flash-said"><small>You used to say</small>{card.said}</p>}
            {card.note && <p className="hint">{card.note}</p>}
          </div>
        )}
        {recording && <LiveTape level={rec.level} active />}
      </article>
      {open ? (
        <div className="grades" role="group" aria-label="How did it go?">
          {GRADES.map((g, i) => <button type="button" key={g.grade} className={`grade grade-${g.grade}`} onClick={() => void grade(g.grade)}><Key>{g.grade}</Key><strong>{g.label}</strong><small className="mono">{card.next[i]}</small></button>)}
        </div>
      ) : (
        <div className="review-ask">
          <p>Say it out loud, then check.</p>
          <div className="row"><Button onClick={() => void reveal()} disabled={rec.status === 'working'}>{recording ? 'Stop and check' : 'Show answer'}</Button>{!recording && <Button look="line" icon="mic" disabled={rec.status !== 'idle'} onClick={mic}>Check my words</Button>}</div>
          {rec.error && <p className="problem" role="alert">{rec.error}</p>}
        </div>
      )}
      <p className="hint keys"><Key>Space</Key> {open ? 'hear it again' : 'show answer'} {!open && <><Key>M</Key> say it into the mic </>}<Key>1</Key> to <Key>4</Key> grade <Key>U</Key> undo</p>
      {editing && <CardSheet card={card} onClose={changed => { setEditing(false); if (changed) void load(); }} />}
    </div>
  );
}

/** The gapped sentence, with real gaps instead of underscores. */
export const Gapped = ({ text }: { text: string }) => (
  <p className="gapped">{text.split(/(_{2,})/).map((part, i) => (/^_{2,}$/.test(part) ? <i key={i} aria-label="blank" /> : <span key={i}>{part}</span>))}</p>
);
