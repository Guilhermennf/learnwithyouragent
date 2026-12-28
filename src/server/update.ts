// The app can make itself newer. Once a day it asks GitHub which version is the newest. The button then gets that file, unpacks
// it next to the data, and lets the new version open a copy of the data. Only when that works does the window start again with
// the new version, see scripts/start.js. Nothing that runs is ever overwritten, so an update that stops halfway changes nothing.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import type { DB } from '../core/db.ts';
import { HintError } from '../core/jobs.ts';
import { later, t } from '../shared/i18n.ts';
import type { UpdateStatus } from '../shared/schema.ts';
import { REPOSITORY, ZIPS } from '../shared/text.ts';
import { silent, type Send } from './agent/service.ts';
import { findBin } from './bin.ts';
import { paths, ROOT } from './paths.ts';

/** scripts/start.js starts the app again when it ends with this number. */
export const AGAIN = 75;
const LATEST = `${REPOSITORY.replace('github.com', 'api.github.com/repos')}/releases/latest`, HOUR = 3_600_000, NUMBER = /^\d+\.\d+\.\d+$/;
const windows = process.platform === 'win32', run = promisify(execFile);
export const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0;

/** What GitHub says about a release. It counts the SHA-256 of every file itself. */
const Answer = z.object({
  tag_name: z.string().regex(/^v\d+\.\d+\.\d+$/), html_url: z.string().startsWith(`${REPOSITORY}/`),
  assets: z.array(z.object({ name: z.string(), size: z.number(), digest: z.string().nullish(), browser_download_url: z.string() })),
});
type Release = { version: string; page: string; file?: { url: string; size: number; sha256: string } };
type Known = { daily: boolean; asked: number | null; next: Release | null };

/** These go through t() where they are shown. */
const STEPS = { get: later('Getting the new version'), unpack: later('Unpacking it'), try: later('Trying it with a copy of your data'), wait: later('Waiting until your AI is done'), start: later('Starting the new version') };

/** This file stays when versions come and go, so an icon or another program can always open it. */
const PASS_ON = windows
  ? '@echo off\r\nrem Opens the newest version of Learn With Your Agent. The update button puts them into this folder.\r\nfor /f "usebackq delims=" %%v in ("%~dp0newest.txt") do call "%~dp0%%v\\start.cmd" %*\r\n'
  : '#!/bin/bash\n# Opens the newest version of Learn With Your Agent. The update button puts them into this folder.\nhere="$(cd "$(dirname "$0")" && pwd)"\nexec "$here/$(cat "$here/newest.txt")/start.command" "$@"\n';

type Options = {
  db: DB; version: string; /** ends the app so that its window starts it again. Without such a window there is no button */ again?: () => void;
  /** stand-ins for tests */ send?: Send; root?: string; folder?: string;
};

export function updates({ db, version, again, send = fetch, root = ROOT, folder = paths.versions }: Options) {
  let going: { step: string; part: number } | undefined, problem: UpdateStatus['problem'], asking: Promise<void> | null = null, /** GitHub did not answer: leave it alone until then */ quiet = 0;
  const has = (...path: string[]) => existsSync(join(root, ...path));
  /** A download replaces itself, a copy of the code asks git, and a package from npx only knows its next command. */
  const way = has('src') ? 'code' : has('node') ? 'download' : 'package';
  const known = (): Known => ({ daily: true, asked: null, next: null, ...db.local.get<Partial<Known>>('update') });
  const keep = (change: Partial<Known>) => db.local.set('update', { ...known(), ...change });
  const waiting = () => { const { next } = known(); return next && newer(next.version, version) ? next : null; };

  const status = (): UpdateStatus => {
    const { daily, asked } = known(), next = waiting();
    return {
      version, daily, asked, problem, going: going && { step: t(going.step), part: going.part },
      next: next && {
        version: next.version, page: next.page, button: !!again && (way === 'download' ? !!next.file : way === 'code' && has('.git') && !!findBin('git')),
        command: way === 'package' ? `npx --yes ${REPOSITORY}/releases/download/v${next.version}/learnwithyouragent-${next.version}.tgz` : way === 'code' && has('.git') ? 'git pull' : undefined,
      },
    };
  };

  /** GitHub learns that somebody asks, and nothing else. */
  async function ask() {
    const said = await send(LATEST, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'learnwithyouragent' }, signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : null), () => null);
    const { data } = Answer.safeParse(said);
    if (!data) throw silent('GitHub');
    const zip = data.assets.find(a => a.name === `learnwithyouragent-${ZIPS[`${process.platform}-${process.arch}`]}.zip`), sha256 = zip?.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
    keep({ asked: Date.now(), next: { version: data.tag_name.slice(1), page: data.html_url, file: zip && sha256 && zip.browser_download_url.startsWith(`${REPOSITORY}/releases/download/`) ? { url: zip.browser_download_url, size: zip.size, sha256 } : undefined } });
  }
  /** Once a day, or when somebody wants to know it now. */
  async function check(now = false) {
    const { daily, asked } = known();
    if (going || !now && (!daily || Date.now() < Math.max((asked ?? 0) + 24 * HOUR, quiet))) return;
    try { await (asking ??= ask().finally(() => { asking = null; })); } catch (e) { quiet = Date.now() + HOUR; if (now) throw e; }
  }

  async function download({ url, size, sha256 }: NonNullable<Release['file']>) {
    const stuck = new AbortController(), parts: Uint8Array[] = [], hash = createHash('sha256');
    let bytes = 0, clock: NodeJS.Timeout | undefined;
    const wait = () => { clearTimeout(clock); clock = setTimeout(() => stuck.abort(), 60_000); };
    try {
      wait();
      const answer = await send(url, { signal: stuck.signal });
      if (!answer.ok || !answer.body) throw new Error();
      for await (const part of answer.body) { wait(); parts.push(part); hash.update(part); if ((bytes += part.length) > size) throw new Error(); going = { step: STEPS.get, part: Math.min(1, bytes / size) * 0.85 }; }
    } catch { throw new HintError(t('The new version could not be downloaded.'), t('Check your internet connection, then try again.')); } finally { clearTimeout(clock); }
    if (hash.digest('hex') !== sha256) throw new HintError(t('The download is not the file that GitHub promised.'), t('The app did not use it. Try again.'));
    return Buffer.concat(parts, bytes);
  }

  function unpack(zip: Uint8Array, to: string) {
    rmSync(to, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // what an earlier try left behind
    for (const [name, data] of Object.entries(unzipSync(zip))) {
      const file = join(to, name);
      if (name.endsWith('/') || !file.startsWith(to + sep)) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    }
    for (const program of [join(to, 'start.command'), join(to, 'app', 'node', 'node')]) if (existsSync(program)) chmodSync(program, 0o755); // the ZIP says so, but only to programs that ask
  }

  /** The data right before the update. A newer version may write it in a new way, and this copy is the way back. There is only ever one. */
  function copyData() {
    const file = join(folder, `data-of-${version}.db`), fresh = `${file}.new`;
    mkdirSync(folder, { recursive: true });
    rmSync(fresh, { force: true });
    db.run('VACUUM INTO ?', fresh);
    for (const name of readdirSync(folder)) if (/^data-of-.*\.db$/.test(name)) rmSync(join(folder, name));
    renameSync(fresh, file);
    return file;
  }

  /** Whether the new version runs on this computer and understands the data. It gets a copy, in a folder of its own. */
  async function tryOut(place: string, name: string, data: string) {
    const home = mkdtempSync(join(tmpdir(), 'learnwithyouragent-try-'));
    try {
      copyFileSync(data, join(home, 'data.db'));
      const { stdout } = await run(join(place, 'app', 'node', windows ? 'node.exe' : 'node'), [join(place, 'app', 'scripts', 'start.js'), '--inside', 'try'], { env: { ...process.env, LEARNWITHYOURAGENT_HOME: home }, timeout: 120_000, windowsHide: true });
      if (!stdout.trim().endsWith(name)) throw new Error(stdout);
    } catch (e) {
      console.error(e);
      rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      throw new HintError(t('The new version does not run on this computer.'), t('You keep the version you have, and your data did not change.'));
    } finally { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }

  async function replace({ version: name, file }: Release) {
    const place = join(folder, name), zip = await download(file!);
    going = { step: STEPS.unpack, part: 0.88 };
    await sleep(50); // the page can still ask before the unpacking takes a second or two
    unpack(zip, place);
    going = { step: STEPS.try, part: 0.93 };
    await tryOut(place, name, copyData());
    const start = join(folder, windows ? 'start.cmd' : 'start.command'), sign = join(folder, 'newest.txt');
    if (!existsSync(start) || readFileSync(start, 'utf8') !== PASS_ON) { writeFileSync(start, PASS_ON); chmodSync(start, 0o755); } // Windows may be reading it right now, so it only changes when it has to
    writeFileSync(`${sign}.new`, name);
    renameSync(`${sign}.new`, sign); // from here on, the new version is the one that starts
  }

  /** Exactly the code of the new version, and only when git can add it without touching what the person changed. */
  async function pull({ version: name }: Release) {
    const git = findBin('git')!, act = (...args: string[]) => run(git.file, [...git.prefix, ...args], { cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 300_000, windowsHide: true });
    try { await act('fetch', '--no-tags', `${REPOSITORY}.git`, `refs/tags/v${name}`); going = { step: STEPS.get, part: 0.8 }; copyData(); await act('merge', '--ff-only', 'FETCH_HEAD'); }
    catch (e) { throw new HintError(t('Git could not update this folder.'), `${(e as { stderr?: string }).stderr ?? (e as Error).message}`.trim().slice(0, 600)); }
  }

  /** Runs on after the answer to the button. `busy` says whether an AI still works on something, and that should not get lost. */
  async function start(busy: () => boolean) {
    const next = waiting();
    if (going || !next || !status().next?.button) return;
    problem = undefined;
    going = { step: STEPS.get, part: 0 };
    try {
      await (way === 'code' ? pull(next) : replace(next));
      while (busy()) { going = { step: STEPS.wait, part: 0.97 }; await sleep(1000); }
      going = { step: STEPS.start, part: 1 };
      await sleep(1500); // long enough for the page to read it
      again!();
    } catch (e) {
      going = undefined;
      const { message } = e as Error;
      problem = e instanceof HintError ? { message, hint: e.hint } : { message: /ENOSPC|disk is full/.test(message) ? t('Your disk is full. The update needs about 300 MB.') : t('The update stopped: {problem}', { problem: message.slice(0, 300) }), hint: t('You keep the version you have, and your data did not change.') };
    }
  }

  /** Older versions go when a newer one runs. Windows does not rename a folder that a program still uses, so that one waits for the next start. */
  function tidy() {
    let names: string[] = [], sign = '';
    try { names = readdirSync(folder); sign = readFileSync(join(folder, 'newest.txt'), 'utf8').trim(); } catch { /* there was no update yet */ }
    for (const name of names) try {
      const old = join(folder, `${name.replace(/\.old$/, '')}.old`);
      if (NUMBER.test(name) && name !== sign && newer(version, name)) renameSync(join(folder, name), old); else if (!name.endsWith('.old')) continue;
      rmSync(old, { recursive: true, force: true });
    } catch { /* the next start tries again */ }
  }

  return { status, check, start, tidy, daily: (daily: boolean) => keep({ daily }) };
}
export type Updates = ReturnType<typeof updates>;
