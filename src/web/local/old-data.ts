// For a few days in December 2026, the website itself kept what people learned. The app now only runs on a computer, so
// this takes the old data out of the browser as one backup file, which the app on the computer can read.
import { exportAll } from '../../core/backup.ts';
import { openDb } from '../../core/db.ts';
import { openMemory } from './sqlite.ts';

const NAME = 'learnwithyouragent', FLAG = 'started';
export const hasOldData = () => { try { return !!localStorage.getItem(FLAG); } catch { return false; } };

export async function saveOldData() {
  const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const opening = indexedDB.open(NAME, 1);
  opening.onupgradeneeded = () => { opening.result.createObjectStore('files'); };
  const files = await done(opening), bytes = await done(files.transaction('files').objectStore('files').get('data.db')) as Uint8Array | undefined;
  files.close();
  const backup = exportAll(openDb(await openMemory(bytes))), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
  a.download = 'backup.learnwithyouragent.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export function removeOldData() { indexedDB.deleteDatabase(NAME); localStorage.removeItem(FLAG); }
