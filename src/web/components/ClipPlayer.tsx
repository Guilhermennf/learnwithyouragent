// A real speaker in YouTube's own player, steered with its message protocol: no outside script runs in the app.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Clip } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { Shadower } from './Shadower.tsx';
import { Button, clock, Field, Problem } from './ui.tsx';

const ORIGIN = 'https://www.youtube-nocookie.com';

export function ClipPlayer({ clip: first, sessionId = null, onNamed }: { clip: Clip; sessionId?: string | null; onNamed?: () => void }) {
  const [clip, setClip] = useState(first), [ready, setReady] = useState(false), [now, setNow] = useState(0), [looping, setLooping] = useState(first.loopEnd > 0), [error, setError] = useState<ApiError | null>(null), [text, setText] = useState(''), [open, setOpen] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null), time = useRef(0), watch = useRef<((t: number) => void) | null>(null);
  const send = useCallback((func: string, args: unknown[] = []) => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), ORIGIN), []);

  const [about, setAbout] = useState<{ title: string; author: string } | null>(null);
  /** The website cannot ask YouTube for the title of a pasted link. The player knows it. */
  useEffect(() => {
    if (about && !first.channel) void api<Clip>(`/clips/${first.id}`, { method: 'PATCH', json: { title: about.title.slice(0, 200), channel: about.author.slice(0, 120) } }).then(c => { setClip(c); onNamed?.(); }, () => {});
  }, [about]);

  useEffect(() => {
    const hello = setInterval(() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), ORIGIN), 400);
    const on = (e: MessageEvent) => {
      if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow) return;
      let m: { event?: string; info?: { currentTime?: number; videoData?: { title?: string; author?: string } } };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      setReady(true); clearInterval(hello);
      const v = m.info?.videoData;
      if (v?.title) setAbout(known => known ?? { title: v.title!, author: v.author ?? '' });
      if (typeof m.info?.currentTime === 'number') { time.current = m.info.currentTime; setNow(m.info.currentTime); watch.current?.(m.info.currentTime); }
    };
    addEventListener('message', on);
    return () => { removeEventListener('message', on); clearInterval(hello); };
  }, []);

  const { loopStart: a, loopEnd: b } = clip;
  useEffect(() => { if (looping && b > a && now >= b && now < b + 3 && !watch.current) send('seekTo', [a, true]); }, [now, looping, a, b, send]);

  const save = async (change: { loopStart?: number; loopEnd?: number; transcript?: string }) => {
    try { setClip(await api<Clip>(`/clips/${clip.id}`, { method: 'PATCH', json: change })); setError(null); return true; } catch (e) { setError(e as ApiError); return false; }
  };
  const mark = (side: 'loopStart' | 'loopEnd') => { void save({ [side]: Math.max(0, Math.round((time.current - (side === 'loopStart' ? 0.3 : 0)) * 10) / 10) }); if (side === 'loopEnd') setLooping(true); };

  /** Lines inside the loop, or everything when no loop is set. */
  const inside = useMemo(() => clip.segments.filter(s => b <= a || (s.end > a + 0.2 && s.start < b - 0.2)), [clip.segments, a, b]);
  const lines = useMemo(() => inside.map(s => ({ text: s.text })), [inside]);
  const playModel = useCallback((i: number, rate: number) => {
    const s = inside[i];
    let end = () => {};
    const done = new Promise<void>(r => { end = r; }), mine = (t: number) => { if (t >= s.end - 0.05 && t < s.end + 4) stop(); };
    const stop = () => { if (watch.current === mine) { watch.current = null; send('pauseVideo'); } end(); };
    send('setPlaybackRate', [rate]); send('seekTo', [s.start, true]); send('playVideo');
    watch.current = mine;
    setTimeout(stop, ((s.end - s.start) / rate + 6) * 1000); // in case the player never reports the end
    return { done, stop };
  }, [inside, send]);

  return (
    <div className="clip">
      <div className="clip-frame">
        <iframe ref={frame} title={clip.title} src={`${ORIGIN}/embed/${clip.videoId}?enablejsapi=1&playsinline=1&rel=0&cc_load_policy=1&origin=${encodeURIComponent(location.origin)}`} allow="autoplay; encrypted-media; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      </div>
      <div className="clip-loop">
        <span className="mono">{clock(now)}</span>
        <Button small look="line" disabled={!ready} onClick={() => mark('loopStart')}>Loop from {a > 0 ? clock(a) : 'here'}</Button>
        <Button small look="line" disabled={!ready} onClick={() => mark('loopEnd')}>to {b > 0 ? clock(b) : 'here'}</Button>
        {b > a && <Button small look={looping ? 'tint' : 'line'} icon="loop" onClick={() => { setLooping(!looping); if (!looping) send('seekTo', [a, true]); }}>{looping ? 'Looping' : 'Loop off'}</Button>}
        {(a > 0 || b > 0) && <Button small look="plain" onClick={() => { setLooping(false); void save({ loopStart: 0, loopEnd: 0 }); }}>Clear</Button>}
      </div>
      {clip.focus && <p><strong>Copy this:</strong> {clip.focus}</p>}
      <Problem error={error} />
      {lines.length > 0 && !open ? (
        <><Shadower key={`${a}-${b}-${clip.segments.length}`} lines={lines} topicId={clip.topicId} sessionId={sessionId} playModel={playModel} /><Button small look="plain" onClick={() => setOpen(true)}>Replace the transcript</Button></>
      ) : (
        <Field label="Shadow it line by line" hint={<>On YouTube, open the description, press <strong>Show transcript</strong>, select everything and paste it here with the times.</>}>
          {id => <>
            <textarea id={id} rows={4} value={text} onChange={e => setText(e.target.value)} placeholder={'0:00\nHi everyone, today I want to talk about...'} />
            <div className="row"><Button small disabled={!text.trim()} onClick={async () => { if (await save({ transcript: text })) { setText(''); setOpen(false); } }}>Use this transcript</Button><a className="btn btn-plain btn-small" href={`https://www.youtube.com/watch?v=${clip.videoId}`} target="_blank" rel="noreferrer">Open on YouTube</a>{open && <Button small look="plain" onClick={() => setOpen(false)}>Cancel</Button>}</div>
          </>}
        </Field>
      )}
    </div>
  );
}
