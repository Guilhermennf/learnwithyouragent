// Real speakers for shadowing. Videos stay on YouTube and play in its own player: nothing is downloaded.
import type { Clip, Segment } from '../shared/schema.ts';
import { uid, type DB } from './db.ts';

export type Found = { id: string; title: string; channel: string; seconds: number };

export function videoId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  try {
    const u = new URL(text), host = u.hostname.replace(/^(www|m|music)\./, '');
    const id = host === 'youtu.be' ? u.pathname.slice(1, 12)
      : host === 'youtube.com' || host === 'youtube-nocookie.com' ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

const seconds = (stamp: string) => stamp.replace(',', '.').split(':').reduce((t, n) => t * 60 + Number(n), 0);

/** Accepts a transcript copied from YouTube, or the text of an .srt or .vtt file. */
export function parseTranscript(text: string): Segment[] {
  const out: Segment[] = [], lines = text.replace(/\r/g, '').split('\n');
  let start: number | null = null, end = 0, words: string[] = [];
  const flush = () => { if (start !== null && words.length) out.push({ start, end, text: words.join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() }); words = []; };
  for (const raw of lines) {
    const line = raw.trim();
    const range = line.match(/^((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/);
    const stamp = line.match(/^((?:\d+:)?\d{1,2}:\d{2})(?:\s+(.*))?$/);
    if (range) { flush(); start = seconds(range[1]); end = seconds(range[2]); }
    else if (stamp) { flush(); start = seconds(stamp[1]); end = 0; if (stamp[2]) words.push(stamp[2]); }
    // Skip counters, headers and the spoken form of the time ("1 minute, 5 seconds") that YouTube adds when copying.
    else if (line && !/^\d+$/.test(line) && !/^(WEBVTT|NOTE\b|Kind:|Language:)/.test(line) && !/^\d+ (hours?|minutes?|seconds?)(,? (and )?\d+ (minutes?|seconds?))*$/.test(line) && start !== null) words.push(line);
  }
  flush();
  return out.map((s, i) => ({ ...s, end: s.end || out[i + 1]?.start || s.start + 5 })).filter(s => s.text && s.end > s.start).slice(0, 2000);
}

type Row = { id: string; video_id: string; title: string; channel: string; seconds: number; topic_id: string | null; why: string; focus: string; segments: string; loop_start: number; loop_end: number; created_at: number };
const toClip = (r: Row): Clip => ({
  id: r.id, videoId: r.video_id, title: r.title, channel: r.channel, seconds: r.seconds, topicId: r.topic_id, why: r.why, focus: r.focus,
  segments: JSON.parse(r.segments), loopStart: r.loop_start, loopEnd: r.loop_end, createdAt: r.created_at,
});

export function clipStore(db: DB) {
  const get = (id: string) => { const r = db.get<Row>('SELECT * FROM clips WHERE id = ? AND deleted_at IS NULL', id); return r ? toClip(r) : null; };
  const add = (c: { videoId: string; title: string; channel: string; seconds?: number; topicId?: string | null; why?: string; focus?: string }): Clip => {
    const same = db.get<Row>('SELECT * FROM clips WHERE video_id = ? AND deleted_at IS NULL', c.videoId);
    if (same) return toClip(same);
    const now = Date.now(), id = uid();
    db.put('clips', { id, video_id: c.videoId, title: c.title, channel: c.channel, seconds: c.seconds ?? 0, topic_id: c.topicId ?? null, why: c.why ?? '', focus: c.focus ?? '', segments: '[]', loop_start: 0, loop_end: 0, created_at: now, updated_at: now, deleted_at: null });
    return get(id)!;
  };
  const list = () => db.all<Row>('SELECT * FROM clips WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200').map(toClip);
  const edit = (id: string, c: { title?: string; channel?: string; segments?: Segment[]; loopStart?: number; loopEnd?: number }) => {
    db.patch('clips', id, { ...(c.title && { title: c.title }), ...(c.channel && { channel: c.channel }), ...(c.segments && { segments: JSON.stringify(c.segments) }), ...(c.loopStart !== undefined && { loop_start: c.loopStart }), ...(c.loopEnd !== undefined && { loop_end: c.loopEnd }) });
    return get(id);
  };
  const remove = (id: string) => db.patch('clips', id, { deleted_at: Date.now() });
  return { get, add, list, edit, remove };
}
export type ClipStore = ReturnType<typeof clipStore>;
