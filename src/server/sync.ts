// Sync without an account. Point the app at a folder that Drive, iCloud, Dropbox or Syncthing already keeps
// in step. Every device writes only its own file there and merges what the others wrote.
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { SYNCED, type DB } from './db.ts';

export type Backup = { format: 'learnwithyouragent'; version: 1; device: string; at: number; tables: Record<string, Record<string, SQLInputValue>[]> };

export function exportAll(db: DB): Backup {
  const tables = Object.fromEntries(SYNCED.map(t => [t, db.all<Record<string, SQLInputValue>>(`SELECT * FROM ${t}`)]));
  return { format: 'learnwithyouragent', version: 1, device: db.local.get<string>('device')!, at: Date.now(), tables };
}

/** The newest version of each row wins. Running it twice changes nothing. "lawyoa" was the name of version 0.1. */
export function mergeAll(db: DB, backup: unknown) {
  const b = backup as Backup;
  if (!['learnwithyouragent', 'lawyoa'].includes(b?.format) || typeof b.tables !== 'object') throw new Error('This is not a Learn With Your Agent backup.');
  if (b.version !== 1) throw new Error('This backup comes from a newer version of the app. Update this one first.');
  let changed = 0;
  db.tx(() => {
    for (const table of SYNCED) {
      const columns = db.all<{ name: string; notnull: number; dflt_value: unknown; pk: number }>(`PRAGMA table_info(${table})`);
      for (const row of b.tables[table] ?? []) {
        if (typeof row.id !== 'string' || typeof row.updated_at !== 'number') continue;
        const mine = db.get<{ updated_at: number }>(`SELECT updated_at FROM ${table} WHERE id = ?`, row.id);
        if (mine && mine.updated_at >= row.updated_at) continue;
        // Only columns this version knows, so a file can never smuggle in anything else.
        const clean = Object.fromEntries(columns.filter(c => row[c.name] !== undefined).map(c => [c.name, row[c.name]]));
        if (columns.some(c => c.notnull && !c.pk && c.dflt_value === null && clean[c.name] == null)) continue;
        // Recordings stay on the device that made them.
        if (table === 'talks') clean.audio = db.get<{ audio: string | null }>('SELECT audio FROM talks WHERE id = ?', row.id)?.audio ?? null;
        db.put(table, clean);
        changed++;
      }
    }
  });
  return changed;
}

export function folderSync(db: DB) {
  const seen = new Map<string, number>();
  const check = (dir: string) => {
    if (!isAbsolute(dir)) return 'Use the full path of the folder.';
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return 'This folder does not exist.';
    return null;
  };
  const run = () => {
    const dir = db.settings.get().syncDir;
    if (!dir || check(dir)) return null;
    const own = `learnwithyouragent-${db.local.get<string>('device')}.json`;
    let merged = 0, devices = 0;
    for (const name of readdirSync(dir)) {
      if (!/^(learnwithyouragent|lawyoa)-[\w-]+\.json$/.test(name) || name === own) continue;
      devices++;
      const file = join(dir, name), stamp = statSync(file).mtimeMs;
      if (seen.get(name) === stamp) continue;
      try { merged += mergeAll(db, JSON.parse(readFileSync(file, 'utf8'))); seen.set(name, stamp); } catch { /* half-synced file: the next round reads it again */ }
    }
    const temp = join(dir, `${own}.tmp`);
    writeFileSync(temp, JSON.stringify(exportAll(db)));
    renameSync(temp, join(dir, own));
    db.local.set('lastSync', Date.now());
    return { merged, devices };
  };
  return { check, run };
}

/** Tab-separated file that Anki imports directly, so nobody is locked in. */
export function exportForAnki(db: DB) {
  const clean = (s: string) => s.replaceAll('\t', ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\r?\n/g, '<br>');
  const rows = db.all<{ front: string; hint: string; back: string; note: string; deck: string }>('SELECT front, hint, back, note, deck FROM cards WHERE deleted_at IS NULL ORDER BY created_at');
  return ['#separator:tab', '#html:true', '#notetype:Basic', '#deck column:3',
    ...rows.map(r => [[r.front, r.hint].filter(Boolean).map(clean).join('<br><br>'), [r.back, r.note].filter(Boolean).map(clean).join('<br><br>'), clean(r.deck || 'Learn With Your Agent')].join('\t'))].join('\n');
}
