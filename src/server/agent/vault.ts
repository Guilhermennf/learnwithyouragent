// What the learner connected to this app. A key or a sign-in can spend the learner's money, so all of them live in one
// file next to the data, which only the learner's own user account can read. They are never in the database, a backup,
// the sync folder, a log, an address, or an answer to a page.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME } from '../paths.ts';
import type { ChatGptLogin } from './chatgpt.ts';

export type Connection = { key?: string; url?: string; model?: string };
export type Saved = { services?: Record<string, Connection>; chatgpt?: ChatGptLogin };

export function openVault(file = join(HOME, 'connections.json')) {
  const read = (): Saved => { try { return JSON.parse(readFileSync(file, 'utf8')) as Saved; } catch { return {}; } };
  /** Written next to the old file and then swapped, so a crash never leaves half of it. */
  const change = (edit: (saved: Saved) => void) => {
    const saved = read(), next = `${file}.${process.pid}.new`;
    edit(saved);
    writeFileSync(next, JSON.stringify(saved, null, 2), { mode: 0o600 });
    renameSync(next, file);
  };
  return { read, change };
}
export type Vault = ReturnType<typeof openVault>;
