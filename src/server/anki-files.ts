// Anki on this computer. The original collection is copied, and only the copy is opened.
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdDecompressSync } from 'node:zlib';
import { collectionIn, readCollection, type AnkiPreview } from '../core/anki.ts';

export function findProfiles() {
  const base = process.platform === 'win32' ? join(process.env.APPDATA ?? '', 'Anki2')
    : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'Anki2')
    : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'Anki2');
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(base, d.name, 'collection.anki2')))
    .map(d => ({ name: d.name, file: join(base, d.name, 'collection.anki2') }));
}

/** `fill` puts a collection at the path it gets. The copy is gone afterwards, whatever happens. */
async function readCopy(fill: (copy: string) => void): Promise<AnkiPreview> {
  const dir = mkdtempSync(join(tmpdir(), 'learnwithyouragent-anki-')), copy = join(dir, 'collection.anki2');
  try {
    fill(copy);
    const db = new DatabaseSync(copy);
    try { return await readCollection(sql => db.prepare(sql).all()); } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A live collection comes with a write-ahead log, which holds the latest reviews. */
export const readProfile = (file: string) => readCopy(copy => { copyFileSync(file, copy); if (existsSync(`${file}-wal`)) copyFileSync(`${file}-wal`, `${copy}-wal`); });
export const readPackage = (bytes: Uint8Array) => readCopy(copy => writeFileSync(copy, collectionIn(bytes, (data, limit) => zstdDecompressSync(data, { maxOutputLength: limit }))));
