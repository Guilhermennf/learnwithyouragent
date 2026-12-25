// The database of a computer: one file, opened with the SQLite that comes with Node.
import { DatabaseSync } from 'node:sqlite';
import { openDb, type Sqlite } from '../core/db.ts';

export function sqliteFile(file: string): Sqlite {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000;'); // your agent may write over MCP at the same moment
  return { exec: sql => db.exec(sql), all: (sql, args) => db.prepare(sql).all(...args), run: (sql, args) => { db.prepare(sql).run(...args); }, close: () => db.close() };
}

export const openFile = (file: string) => openDb(sqliteFile(file));
