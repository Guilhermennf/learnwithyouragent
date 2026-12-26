// Everything the learner has, as one file. Two copies can always be merged: the newest version of each row wins.
import { t } from '../shared/i18n.ts';
import { SYNCED, type DB, type Value } from './db.ts';
import { HintError } from './jobs.ts';

export type Backup = { format: 'learnwithyouragent'; version: 1; device: string; at: number; tables: Record<string, Record<string, Value>[]> };

export function exportAll(db: DB): Backup {
  const tables = Object.fromEntries(SYNCED.map(table => [table, db.all<Record<string, Value>>(`SELECT * FROM ${table}`)]));
  return { format: 'learnwithyouragent', version: 1, device: db.local.get<string>('device')!, at: Date.now(), tables };
}

/** The newest version of each row wins. Running it twice changes nothing. "lawyoa" was the name of version 0.1. */
export function mergeAll(db: DB, backup: unknown) {
  const b = backup as Backup;
  if (!['learnwithyouragent', 'lawyoa'].includes(b?.format) || typeof b.tables !== 'object') throw new HintError(t('This is not a Learn With Your Agent backup.'), '');
  if (b.version !== 1) throw new HintError(t('This backup comes from a newer version of the app. Update this one first.'), '');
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

/** Tab-separated file that Anki imports directly, so nobody is locked in. */
export function exportForAnki(db: DB) {
  const clean = (s: string) => s.replaceAll('\t', ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\r?\n/g, '<br>');
  const rows = db.all<{ front: string; hint: string; back: string; note: string; deck: string }>('SELECT front, hint, back, note, deck FROM cards WHERE deleted_at IS NULL ORDER BY created_at');
  return ['#separator:tab', '#html:true', '#notetype:Basic', '#deck column:3',
    ...rows.map(r => [[r.front, r.hint].filter(Boolean).map(clean).join('<br><br>'), [r.back, r.note].filter(Boolean).map(clean).join('<br><br>'), clean(r.deck || 'Learn With Your Agent')].join('\t'))].join('\n');
}
