import type { Feedback, Talk } from '../shared/schema.ts';
import { wordsOf } from '../shared/text.ts';
import { uid, type DB } from './db.ts';

/** Where recordings are kept: a folder on a computer, the memory of the page in the demo. */
export type Recordings = { has: (name: string) => boolean; save: (name: string, bytes: Uint8Array<ArrayBuffer>) => void | Promise<void>; remove: (name: string) => void | Promise<void> };
export const NO_RECORDINGS: Recordings = { has: () => false, save: () => {}, remove: () => {} };

type Row = {
  id: string; topic_id: string | null; session_id: string | null; mode: Talk['mode'] | 'shadow'; prompt: string; round: number; seconds: number;
  spoken: number; pauses: number; transcript: string; audio: string | null; feedback: string | null; created_at: number;
};
const TYPES: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/aac': 'aac' };

const words = (s: string) => wordsOf(s).length;
const toTalk = (r: Row, files: Recordings): Talk => ({
  id: r.id, topicId: r.topic_id, sessionId: r.session_id, mode: r.mode as Talk['mode'], prompt: r.prompt, round: r.round, seconds: r.seconds, spoken: r.spoken,
  wpm: r.seconds > 3 ? Math.round(words(r.transcript) / (r.seconds / 60)) : 0, pauses: r.pauses, transcript: r.transcript,
  hasAudio: !!r.audio && files.has(r.audio), feedback: r.feedback ? JSON.parse(r.feedback) : null, createdAt: r.created_at,
});

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/**
 * Three things an agent may never do, checked by code: quote words that the learner did not say, "correct" a sentence
 * into itself, and blame the learner for a word that speech recognition got wrong. Agents do all three sometimes.
 */
export function checkFeedback(feedback: Feedback, { transcript, mode }: Pick<Talk, 'transcript' | 'mode'>): Feedback {
  const all = letters(transcript), said = (quote: string) => quote.split(/\.{3}|…/).every(part => all.includes(letters(part))); // a long quote may leave out its middle
  const misheard = mode === 'write' ? [] : feedback.misheard.filter(m => letters(m.heard) && said(m.heard) && letters(m.heard) !== letters(m.meant));
  const plain = mode === 'write' ? (s: string) => s.trim() : letters; // capitals and commas count only when they were typed
  const meant = (s: string) => misheard.reduce((text, m) => text.replaceAll(letters(m.heard), letters(m.meant)), plain(s));
  return { ...feedback, misheard, fixes: feedback.fixes.filter(f => said(f.said) && plain(f.said) !== plain(f.better) && meant(f.said) !== plain(f.better)) };
}

export function talkStore(db: DB, files: Recordings) {
  const row = (id: string) => db.get<Row>('SELECT * FROM talks WHERE id = ? AND deleted_at IS NULL', id);
  const get = (id: string) => { const r = row(id); return r ? toTalk(r, files) : null; };
  const add = (t: { topicId: string | null; sessionId: string | null; mode: Row['mode']; prompt: string; round: number; seconds: number; spoken: number; pauses: number; transcript: string }) => {
    const now = Date.now(), id = uid();
    db.put('talks', { id, topic_id: t.topicId, session_id: t.sessionId, mode: t.mode, prompt: t.prompt, round: t.round, seconds: t.seconds, spoken: Math.min(t.spoken, t.seconds), pauses: t.pauses, transcript: t.transcript, audio: null, feedback: null, created_at: now, updated_at: now, deleted_at: null });
    return get(id)!;
  };
  const setAudio = async (id: string, type: string, bytes: Uint8Array<ArrayBuffer>) => {
    const ext = TYPES[type.split(';')[0].trim()];
    if (!ext || !row(id)) return false;
    await files.save(`${id}.${ext}`, bytes); // id comes from our own table, never from the URL alone
    db.patch('talks', id, { audio: `${id}.${ext}` });
    return true;
  };
  /** The name of the recording, when it is still here. */
  const audioFile = (id: string) => { const r = row(id); return r?.audio && files.has(r.audio) ? r.audio : null; };
  const setTranscript = (id: string, transcript: string) => db.patch('talks', id, { transcript });
  const setFeedback = (id: string, feedback: Feedback) => {
    const good = checkFeedback(feedback, get(id)!);
    db.patch('talks', id, { feedback: JSON.stringify(good) });
    return good;
  };
  const list = (limit = 100) => db.all<Row>(`SELECT * FROM talks WHERE deleted_at IS NULL AND mode <> 'shadow' ORDER BY created_at DESC LIMIT ?`, limit).map(r => toTalk(r, files));
  const remove = (id: string) => {
    const file = audioFile(id);
    if (file) void files.remove(file);
    db.patch('talks', id, { deleted_at: Date.now(), audio: null, transcript: '', feedback: null });
  };
  /** Minutes of real speech per week, oldest first. */
  const weekly = (weeks = 8) => {
    const now = new Date(); now.setHours(0, 0, 0, 0); now.setDate(now.getDate() - (now.getDay() + 6) % 7);
    return Array.from({ length: weeks }, (_, i) => {
      const from = new Date(now); from.setDate(from.getDate() - 7 * (weeks - 1 - i));
      const to = new Date(from); to.setDate(to.getDate() + 7);
      const s = db.get<{ s: number | null }>('SELECT sum(spoken) s FROM talks WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?', from.getTime(), to.getTime())!.s ?? 0;
      return { from: from.getTime(), minutes: Math.round(s / 6) / 10 };
    });
  };
  return { get, add, setAudio, audioFile, setTranscript, setFeedback, list, remove, weekly };
}
export type TalkStore = ReturnType<typeof talkStore>;
