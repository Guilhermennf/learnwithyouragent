// Everything the app remembers. The same code runs on a computer, on the SQLite inside Node, and in the demo of the website, on SQLite inside the page.
import type { Settings } from '../shared/schema.ts';

export type Value = string | number | null | Uint8Array;
export type Row = Record<string, any>;
/** The little this app needs from SQLite. See src/server/sqlite.ts and src/web/local/sqlite.ts. */
export type Sqlite = { exec: (sql: string) => void; all: (sql: string, args: Value[]) => Row[]; run: (sql: string, args: Value[]) => void; close: () => void };

// Every synced table has id, updated_at and deleted_at. Rows are never removed, only marked,
// so two devices can always merge: the newest version of a row wins.
const MIGRATIONS = [`
CREATE TABLE kv (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE plans (id TEXT PRIMARY KEY, body TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE topics (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, grp TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL, lesson TEXT, lesson_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE TABLE cards (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, front TEXT NOT NULL, hint TEXT NOT NULL DEFAULT '', back TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', said TEXT NOT NULL DEFAULT '', deck TEXT NOT NULL DEFAULT '', topic_id TEXT, source TEXT NOT NULL,
  state INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL, stability REAL NOT NULL DEFAULT 0, difficulty REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0, step INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL DEFAULT 0,
  last_review INTEGER, suspended INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX cards_due ON cards (due) WHERE deleted_at IS NULL AND suspended = 0;
CREATE TABLE reviews (
  id TEXT PRIMARY KEY, card_id TEXT NOT NULL, at INTEGER NOT NULL, grade INTEGER NOT NULL, state INTEGER NOT NULL, ms INTEGER NOT NULL DEFAULT 0,
  before TEXT, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX reviews_at ON reviews (at);
CREATE TABLE talks (
  id TEXT PRIMARY KEY, topic_id TEXT, session_id TEXT, mode TEXT NOT NULL, prompt TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 1,
  seconds REAL NOT NULL, spoken REAL NOT NULL, pauses INTEGER NOT NULL DEFAULT 0, transcript TEXT NOT NULL DEFAULT '', audio TEXT,
  feedback TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE TABLE clips (
  id TEXT PRIMARY KEY, video_id TEXT NOT NULL, title TEXT NOT NULL, channel TEXT NOT NULL DEFAULT '', seconds REAL NOT NULL DEFAULT 0,
  topic_id TEXT, why TEXT NOT NULL DEFAULT '', focus TEXT NOT NULL DEFAULT '', segments TEXT NOT NULL DEFAULT '[]',
  loop_start REAL NOT NULL DEFAULT 0, loop_end REAL NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, unit INTEGER NOT NULL, step INTEGER NOT NULL, drill TEXT NOT NULL, short INTEGER NOT NULL DEFAULT 0,
  minutes TEXT NOT NULL, done TEXT NOT NULL DEFAULT '{}', started_at INTEGER NOT NULL, finished_at INTEGER, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
`, `
CREATE TABLE agent_log (
  at INTEGER NOT NULL, job TEXT NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, tries INTEGER NOT NULL, seconds REAL NOT NULL,
  tokens_in INTEGER, tokens_out INTEGER, result TEXT NOT NULL
);
`];

export const SYNCED = ['kv', 'plans', 'topics', 'cards', 'reviews', 'talks', 'clips', 'sessions'] as const;

export type DB = ReturnType<typeof openDb>;

export const DEFAULT_SETTINGS: Settings = {
  look: 'text', agent: 'auto', model: '', voice: 'af_heart', rate: 1, newPerDay: 8, retention: 0.9, transcriber: 'auto', syncDir: '',
};
// These describe one computer, so they are stored here but never synced.
const LOCAL_KEYS = ['agent', 'model', 'transcriber', 'syncDir'] as const;

export function openDb(db: Sqlite) {
  db.exec('CREATE TABLE IF NOT EXISTS local (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
  const { user_version } = db.all('PRAGMA user_version', [])[0] as { user_version: number };
  for (let v = user_version; v < MIGRATIONS.length; v++) db.exec(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);

  const all = <T = Row>(sql: string, ...args: Value[]) => db.all(sql, args) as T[];
  const get = <T = Row>(sql: string, ...args: Value[]) => db.all(sql, args)[0] as T | undefined;
  const run = (sql: string, ...args: Value[]) => db.run(sql, args);

  const tx = <T>(work: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try { const out = work(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  /** Insert or replace a whole row. Column names come from our own code, never from input. */
  const put = (table: (typeof SYNCED)[number], row: Record<string, Value>) => {
    const keys = Object.keys(row);
    run(`INSERT OR REPLACE INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map(k => row[k]));
  };
  const patch = (table: (typeof SYNCED)[number], id: string, changes: Record<string, Value>) => {
    const keys = Object.keys(changes);
    if (!keys.length) return;
    run(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map(k => changes[k]), Date.now(), id);
  };

  const kv = {
    get: <T>(id: string): T | null => { const r = get<{ body: string }>('SELECT body FROM kv WHERE id = ? AND deleted_at IS NULL', id); return r ? JSON.parse(r.body) : null; },
    set: (id: string, value: unknown) => put('kv', { id, body: JSON.stringify(value), updated_at: Date.now(), deleted_at: null }),
  };
  const local = {
    get: <T>(id: string): T | null => { const r = get<{ body: string }>('SELECT body FROM local WHERE id = ?', id); return r ? JSON.parse(r.body) : null; },
    set: (id: string, value: unknown) => run('INSERT OR REPLACE INTO local (id, body) VALUES (?, ?)', id, JSON.stringify(value)),
  };

  const settings = {
    get: (): Settings => ({ ...DEFAULT_SETTINGS, ...kv.get<Partial<Settings>>('settings'), ...local.get<Partial<Settings>>('settings') }),
    set: (changes: Partial<Settings>) => {
      const mine = Object.entries(changes).filter(([k]) => (LOCAL_KEYS as readonly string[]).includes(k)), shared = Object.entries(changes).filter(([k]) => !(LOCAL_KEYS as readonly string[]).includes(k));
      if (mine.length) local.set('settings', { ...local.get<object>('settings'), ...Object.fromEntries(mine) });
      // Written only when something shared changed: the newest row wins on every computer.
      if (shared.length) kv.set('settings', { ...kv.get<object>('settings'), ...Object.fromEntries(shared) });
      return settings.get();
    },
  };

  if (!local.get('device')) local.set('device', uid());
  return { all, get, run, tx, put, patch, kv, local, settings, close: () => db.close() };
}

export const uid = () => crypto.randomUUID();
