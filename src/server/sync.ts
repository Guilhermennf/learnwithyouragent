// Sync without an account. Point the app at a folder that Drive, iCloud, Dropbox or Syncthing already keeps
// in step. Every device writes only its own file there and merges what the others wrote.
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { exportAll, mergeAll } from '../core/backup.ts';
import type { DB } from '../core/db.ts';
import { t } from '../shared/i18n.ts';

export function folderSync(db: DB) {
  const seen = new Map<string, number>();
  const check = (dir: string) => {
    if (!isAbsolute(dir)) return t('Use the full path of the folder.');
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return t('This folder does not exist.');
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
