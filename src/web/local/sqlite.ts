// The database of the website: the official SQLite, compiled to run inside the page. It lives in memory and is
// written to the browser's storage as one file, the same file format a computer uses.
import init, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { Row, Sqlite, Value } from '../../core/db.ts';

let ready: Promise<Sqlite3Static> | undefined;
/** Loaded once, and only when it is needed: it is about 900 KB. */
const sqlite3 = () => (ready ??= init());

function load(lib: Sqlite3Static, db: Database, file: Uint8Array) {
  const p = lib.wasm.allocFromTypedArray(file), { SQLITE_DESERIALIZE_FREEONCLOSE: free, SQLITE_DESERIALIZE_RESIZEABLE: grow } = lib.capi;
  db.checkRc(lib.capi.sqlite3_deserialize(db.pointer!, 'main', p, file.byteLength, file.byteLength, free | grow));
}

/** `onWrite` is called after everything that may have changed the data. */
export async function openMemory(file?: Uint8Array, onWrite: () => void = () => {}): Promise<Sqlite & { file: () => Uint8Array<ArrayBuffer> }> {
  const lib = await sqlite3(), db = new lib.oo1.DB(':memory:');
  if (file?.length) load(lib, db, file);
  return {
    exec: sql => { db.exec(sql); if (!/^\s*(BEGIN IMMEDIATE|ROLLBACK)/.test(sql)) onWrite(); },
    all: (sql, args) => db.exec({ sql, bind: args.length ? args : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Row[],
    run: (sql, args) => { db.exec({ sql, bind: args.length ? args : undefined }); onWrite(); },
    file: () => lib.capi.sqlite3_js_db_export(db.pointer!),
    close: () => db.close(),
  };
}

/** Opens somebody else's database, for example an Anki collection, reads from it and closes it again. */
export async function readFrom<T>(file: Uint8Array, read: (all: (sql: string) => Row[]) => Promise<T>): Promise<T> {
  const db = await openMemory(file);
  try { return await read(sql => db.all(sql, [] as Value[])); } finally { db.close(); }
}
