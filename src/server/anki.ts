// Reads Anki collections and packages. Read-only: the original file is copied before it is opened.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdDecompressSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import type { DB } from './db.ts';

const MAX_BYTES = 600 * 1024 * 1024;

export type AnkiCard = {
  id: string; kind: 'basic' | 'cloze'; front: string; back: string; note: string; deck: string; state: number; due: number;
  stability: number; difficulty: number; reps: number; lapses: number; days: number; lastReview: number | null; suspended: boolean; createdAt: number;
  reviews: { at: number; grade: number; state: number; ms: number }[];
};
export type AnkiPreview = { cards: AnkiCard[]; decks: { name: string; cards: number }[]; reviews: number; media: number; empty: number };

/* ---------- finding and opening files ---------- */

export function findProfiles() {
  const base = process.platform === 'win32' ? join(process.env.APPDATA ?? '', 'Anki2')
    : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'Anki2')
    : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'Anki2');
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(base, d.name, 'collection.anki2')))
    .map(d => ({ name: d.name, file: join(base, d.name, 'collection.anki2') }));
}

/** Copies a live collection (and its write-ahead log) and hands the copy to `work`. */
export function withProfile<T>(file: string, work: (copy: string) => T): T {
  return inTemp(dir => {
    const copy = join(dir, 'collection.anki2');
    copyFileSync(file, copy);
    if (existsSync(`${file}-wal`)) copyFileSync(`${file}-wal`, `${copy}-wal`);
    return work(copy);
  });
}

/** Unpacks the newest collection format found inside an .apkg or .colpkg file. */
export function withPackage<T>(bytes: Uint8Array, work: (copy: string) => T): T {
  const names = ['collection.anki21b', 'collection.anki21', 'collection.anki2'];
  const files = unzipSync(bytes, {
    filter: f => {
      if (!names.includes(f.name)) return false;
      if (f.originalSize > MAX_BYTES) throw new Error('This Anki file is too large to import.');
      return true;
    },
  });
  const name = names.find(n => files[n]);
  if (!name) throw new Error('No Anki collection inside this file. Export it from Anki as .apkg or .colpkg.');
  const data = name.endsWith('b') ? zstdDecompressSync(files[name], { maxOutputLength: MAX_BYTES }) : files[name];
  return inTemp(dir => { const copy = join(dir, 'collection.anki2'); writeFileSync(copy, data); return work(copy); });
}

function inTemp<T>(work: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'learnwithyouragent-anki-'));
  try { return work(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/* ---------- templates and text ---------- */

/** Reads string fields 1 (question) and 2 (answer) from Anki's template settings (protobuf). */
function templateStrings(blob: Uint8Array): [string, string] {
  const out: Record<number, string> = {};
  let i = 0;
  const varint = () => { let v = 0, shift = 1; for (;;) { const b = blob[i++]; v += (b & 127) * shift; if (b < 128 || i >= blob.length) return v; shift *= 128; } };
  while (i < blob.length) {
    const tag = varint(), field = Math.floor(tag / 8), wire = tag % 8;
    if (wire === 0) varint();
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else if (wire === 2) { const n = varint(); if (field <= 2) out[field] = Buffer.from(blob.subarray(i, i + n)).toString('utf8'); i += n; }
    else break;
  }
  return [out[1] ?? '', out[2] ?? ''];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rarr: '→', larr: '←' };

/** Cards are stored as plain text: nothing from an imported deck can run or load in the app. */
export function plain(html: string) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/\[sound:[^\]]*\]/gi, '')
    .replace(/<br\s*\/?>|<\/(div|p|li|tr|h\d)>|<hr[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

function render(template: string, fields: Record<string, string>, cloze: number | null, side: 'front' | 'back') {
  let html = template;
  for (let guard = 0; guard < 8; guard++) {
    const before = html;
    html = html.replace(/\{\{([#^])([^}]+)\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\2\}\}/g, (_, kind: string, name: string, inner: string) =>
      (kind === '#') === !!plain(fields[name.trim()] ?? '') ? inner : '');
    if (html === before) break;
  }
  return html.replace(/\{\{([^}]+)\}\}/g, (_, raw: string) => {
    const parts = raw.trim().split(':'), name = parts.pop()!.trim();
    if (name === 'FrontSide' || ['Tags', 'Type', 'Deck', 'Subdeck', 'Card', 'CardFlag'].includes(name)) return '';
    const value = fields[name] ?? '';
    if (!parts.includes('cloze')) return value;
    return value.replace(CLOZE, (__, n: string, text: string, hint?: string) => side === 'front' && Number(n) === cloze ? `[${hint || '...'}]` : text);
  });
}

/* ---------- reading a collection ---------- */

type NoteType = { fields: string[]; templates: [string, string][] };

export function readCollection(file: string): AnkiPreview {
  const db = new DatabaseSync(file);
  try {
    const all = (sql: string) => db.prepare(sql).all() as Record<string, any>[];
    const has = (table: string) => all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${table}'`).length > 0;
    const crt = Number(all('SELECT crt FROM col')[0].crt);
    const decks = new Map<number, string>(), types = new Map<number, NoteType>();

    if (has('notetypes')) {
      for (const d of all('SELECT id, name FROM decks')) decks.set(d.id, String(d.name).replaceAll('\x1f', '::'));
      for (const t of all('SELECT id FROM notetypes')) types.set(t.id, { fields: [], templates: [] });
      for (const f of all('SELECT ntid, ord, name FROM fields')) types.get(f.ntid)!.fields[f.ord] = f.name;
      for (const t of all('SELECT ntid, ord, config FROM templates')) types.get(t.ntid)!.templates[t.ord] = templateStrings(t.config);
    } else {
      const col = all('SELECT decks, models FROM col')[0];
      for (const d of Object.values<any>(JSON.parse(col.decks))) decks.set(Number(d.id), d.name);
      for (const m of Object.values<any>(JSON.parse(col.models))) {
        types.set(Number(m.id), { fields: m.flds.map((f: any) => f.name), templates: m.tmpls.map((t: any) => [t.qfmt, t.afmt]) });
      }
    }

    const notes = new Map(all('SELECT id, guid, mid, flds FROM notes').map(n => [n.id, n]));
    const history = new Map<number, AnkiCard['reviews']>();
    for (const r of all('SELECT id, cid, ease, time, type FROM revlog WHERE ease BETWEEN 1 AND 4 ORDER BY id')) {
      if (!history.has(r.cid)) history.set(r.cid, []);
      history.get(r.cid)!.push({ at: r.id, grade: r.ease, state: [1, 2, 3, 2][r.type] ?? 2, ms: r.time });
    }

    const out: AnkiCard[] = [];
    let media = 0, empty = 0;
    for (const c of all('SELECT * FROM cards ORDER BY id')) {
      const note = notes.get(c.nid), type = note && types.get(note.mid);
      if (!note || !type) continue;
      const values = String(note.flds).split('\x1f');
      const fields = Object.fromEntries(type.fields.map((name, i) => [name, values[i] ?? '']));
      const isCloze = values.some(v => /\{\{c\d+::/.test(v));
      const [q, a] = type.templates[isCloze ? 0 : c.ord] ?? ['', ''];
      const frontHtml = render(q, fields, isCloze ? c.ord + 1 : null, 'front'), backHtml = render(a, fields, isCloze ? c.ord + 1 : null, 'back');
      if (/\[sound:|<img/i.test(frontHtml + backHtml)) media++;
      const front = plain(frontHtml), answer = plain(backHtml);
      if (!front || !answer) { empty++; continue; }
      // First paragraph is the answer to say out loud; whatever follows is a note.
      const [back, ...rest] = answer.split(/\n+/);

      const home = c.odid || c.did, dueRaw = c.odid ? c.odue : c.due, reviews = history.get(c.id) ?? [];
      let memory: { s?: number; d?: number; lrt?: number } = {};
      try { memory = JSON.parse(c.data || '{}'); } catch { /* very old collections store plain text here */ }
      const state = c.type === 0 ? 0 : c.type === 2 ? 2 : c.type === 3 ? 3 : 1;
      out.push({
        id: `anki_${createHash('sha1').update(`${note.guid}:${c.ord}`).digest('hex').slice(0, 24)}`,
        kind: isCloze ? 'cloze' : 'basic', front, back, note: rest.join('\n'), deck: decks.get(home) ?? 'Anki', state,
        // Review cards store a day number, cards still being learned store a timestamp.
        due: state === 0 ? Date.now() : dueRaw > 1e9 ? dueRaw * 1000 : (crt + dueRaw * 86_400) * 1000,
        // Without FSRS data, Anki's interval is the best available guess of memory stability.
        stability: state === 0 ? 0 : memory.s ?? Math.max(0.5, c.ivl), difficulty: state === 0 ? 0 : memory.d ?? 5,
        reps: c.reps, lapses: c.lapses, days: Math.max(0, c.ivl),
        lastReview: memory.lrt ? memory.lrt * 1000 : reviews.at(-1)?.at ?? null, suspended: c.queue === -1, createdAt: c.id, reviews,
      });
    }
    const perDeck = new Map<string, number>();
    for (const c of out) perDeck.set(c.deck, (perDeck.get(c.deck) ?? 0) + 1);
    return { cards: out, decks: [...perDeck].map(([name, cards]) => ({ name, cards })), reviews: out.reduce((n, c) => n + c.reviews.length, 0), media, empty };
  } finally { db.close(); }
}

/** Safe to run again: known cards are only touched when Anki has a newer review of them. */
export function importCards(db: DB, cards: AnkiCard[], keepSchedule: boolean) {
  const result = { added: 0, updated: 0, unchanged: 0 };
  db.tx(() => {
    for (const c of cards) {
      const known = db.get<{ last_review: number | null; deleted_at: number | null }>('SELECT last_review, deleted_at FROM cards WHERE id = ?', c.id);
      if (known && (!keepSchedule || (c.lastReview ?? 0) <= (known.last_review ?? 0))) { result.unchanged++; continue; }
      const now = Date.now();
      const schedule = keepSchedule
        ? { state: c.state, due: c.due, stability: c.stability, difficulty: c.difficulty, reps: c.reps, lapses: c.lapses, step: 0, days: c.days, last_review: c.lastReview }
        : { state: 0, due: now, stability: 0, difficulty: 0, reps: 0, lapses: 0, step: 0, days: 0, last_review: null };
      if (known) { db.patch('cards', c.id, schedule); result.updated++; }
      else {
        db.put('cards', { id: c.id, kind: c.kind, front: c.front, hint: '', back: c.back, note: c.note, said: '', deck: c.deck, topic_id: null, source: 'anki', ...schedule, suspended: c.suspended ? 1 : 0, created_at: c.createdAt, updated_at: now, deleted_at: null });
        result.added++;
      }
      if (keepSchedule) for (const r of c.reviews) {
        db.run('INSERT OR IGNORE INTO reviews (id, card_id, at, grade, state, ms, before, updated_at, deleted_at) VALUES (?,?,?,?,?,?,NULL,?,NULL)', `${c.id}_${r.at}`, c.id, r.at, r.grade, r.state, r.ms, now);
      }
    }
  });
  return result;
}
