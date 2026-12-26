import { useEffect, useRef, useState, type RefObject } from 'react';
import { BLOCK_INFO } from '../../shared/drills.ts';
import { t } from '../../shared/i18n.ts';
import { BLOCKS, type Block } from '../../shared/schema.ts';
import { useFile } from '../lib/files.ts';
import { playUrl } from '../lib/say.ts';
import { peaks } from '../lib/recorder.ts';
import { clock, Icon } from './ui.tsx';

/** The session as a strip of tape: width is time, red is the part where you talk. */
export function SessionTape({ minutes, done = {}, at }: { minutes: Record<Block, number>; done?: Partial<Record<Block, number>>; at?: Block }) {
  return (
    <ol className="tape">
      {BLOCKS.filter(b => minutes[b] > 0).map(b => (
        <li key={b} className={`tape-${b}`} style={{ flexGrow: minutes[b] }} data-done={done[b] !== undefined} data-at={at === b}>
          <span className="tape-bar" />
          <span className="tape-name">{done[b] !== undefined && <Icon name="check" size={16} />}{t(BLOCK_INFO[b].name)}</span><span className="tape-min">{t('{n} min', { n: minutes[b] })}</span>
        </li>
      ))}
    </ol>
  );
}

/** Your voice, drawn while you speak. */
export function LiveTape({ level, active }: { level: RefObject<number>; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, g = canvas.getContext('2d')!, color = getComputedStyle(canvas).color, bars: number[] = [];
    let frame = 0, last = 0;
    const draw = (now: number) => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const room = Math.floor(w / 6);
      if (active && now - last > 55) { last = now; bars.push(level.current); if (bars.length > room) bars.shift(); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = color;
      for (let i = 0; i < room; i++) {
        const v = bars[i], size = v === undefined ? 3 : Math.max(3, Math.pow(v, 0.7) * h);
        g.globalAlpha = v === undefined ? 0.25 : 1;
        g.beginPath(); g.roundRect(i * 6, (h - size) / 2, 3.5, size, 1.75); g.fill();
      }
      if (active) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active, level]);
  return <canvas ref={ref} className="live-tape" aria-hidden="true" />;
}

/** A finished recording you can play. */
export function Recording({ url: from, seconds, label }: { url: string; seconds: number; label: string }) {
  const url = useFile(from), [heights, setHeights] = useState<number[]>([]), [room, setRoom] = useState(0), [at, setAt] = useState<number | null>(null), stop = useRef<(() => void) | null>(null);
  const total = useRef(seconds), strip = useRef<HTMLSpanElement>(null);
  // As many bars as fit. Thinner than a pixel, the browser would drop some of them.
  useEffect(() => { const watch = new ResizeObserver(([e]) => setRoom(Math.floor(e.contentRect.width / 3.5))); watch.observe(strip.current!); return () => watch.disconnect(); }, []);
  const count = Math.min(room, heights.length), edge = (i: number) => Math.floor(i * heights.length / count), bars = Array.from({ length: count }, (_, i) => Math.max(...heights.slice(edge(i), edge(i + 1))));
  useEffect(() => { if (!url) return; let on = true; peaks(url).then(p => { if (on) { setHeights(p.bars); total.current = p.seconds; } }).catch(() => {}); return () => { on = false; stop.current?.(); }; }, [url]);
  const toggle = () => {
    if (stop.current) { stop.current(); return; }
    if (!url) return;
    const p = playUrl(url, { onTime: setAt });
    stop.current = p.stop;
    void p.done.then(() => { stop.current = null; setAt(null); });
  };
  const played = at === null ? -1 : at / Math.max(0.1, total.current) * bars.length;
  return (
    <button type="button" className="recording" onClick={toggle} aria-label={`${at === null ? t('Play') : t('Stop')}: ${label}`}>
      <Icon name={at === null ? 'play' : 'stop'} size={18} />
      <span className="recording-bars" ref={strip} aria-hidden="true">{bars.map((b, i) => <i key={i} data-on={i <= played} style={{ height: `${Math.max(8, b * 100)}%` }} />)}</span>
      <span className="mono">{clock(at ?? total.current)}</span>
    </button>
  );
}
