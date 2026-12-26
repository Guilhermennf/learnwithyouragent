// The database of the demo: the official SQLite, compiled to run inside the page. It lives in memory, and it uses the
// same file format as on a computer.
import init, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { Row, Sqlite } from '../../core/db.ts';

let ready: Promise<Sqlite3Static> | undefined;
/** Loaded once, and only when it is needed: it is about 900 KB. */
const sqlite3 = () => (ready ??= init());

function load(lib: Sqlite3Static, db: Database, file: Uint8Array) {
  const p = lib.wasm.allocFromTypedArray(file), { SQLITE_DESERIALIZE_FREEONCLOSE: free, SQLITE_DESERIALIZE_RESIZEABLE: grow } = lib.capi;
  db.checkRc(lib.capi.sqlite3_deserialize(db.pointer!, 'main', p, file.byteLength, file.byteLength, free | grow));
}

export async function openMemory(file?: Uint8Array): Promise<Sqlite> {
  const lib = await sqlite3(), db = new lib.oo1.DB(':memory:');
  if (file?.length) load(lib, db, file);
  return {
    exec: sql => { db.exec(sql); },
    all: (sql, args) => db.exec({ sql, bind: args.length ? args : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Row[],
    run: (sql, args) => { db.exec({ sql, bind: args.length ? args : undefined }); },
    close: () => db.close(),
  };
}
