import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Version 0.1 had another name. The first start of a newer one moves its folder, so nobody begins again from zero. */
export function homeFolder(user = homedir()) {
  const home = join(user, '.learnwithyouragent'), old = join(user, '.lawyoa');
  if (existsSync(home) || !existsSync(old)) return home;
  try { renameSync(old, home); return home; } catch { return old; } // the old version is still running and holds it. The next start tries again.
}

// Everything about the learner lives in one folder they can copy, back up or delete.
export const HOME = process.env.LEARNWITHYOURAGENT_HOME ?? homeFolder();

// Works from source (src/server) and from the published build (dist/server).
function findRoot() {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  return dir;
}
export const ROOT = findRoot();
/** The file that runs a command of this app, for whoever has to start one. */
export const CLI = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './cli.ts' : './cli.js', import.meta.url));

const OLD_DB = join(HOME, 'lawyoa.db'); // a moved folder keeps the file it came with
export const paths = {
  db: existsSync(OLD_DB) ? OLD_DB : join(HOME, 'data.db'),
  recordings: join(HOME, 'recordings'),
  voice: join(HOME, 'voice'),
  voiceCache: join(HOME, 'voice-cache'),
  videos: join(HOME, 'videos'),
  /** newer versions of the app that the update button got, see update.ts */
  versions: join(HOME, 'versions'),
  // Agents start in this empty folder, so they never see a project or its instructions.
  agent: join(HOME, 'agent'),
  packs: join(ROOT, 'packs'),
  web: join(ROOT, 'dist', 'web'),
};

export function ensureFolders() {
  for (const dir of [HOME, paths.recordings, paths.voiceCache, paths.videos, paths.agent]) mkdirSync(dir, { recursive: true });
}

/** An AI often runs commands where the folders of the person are closed. */
export function mayWrite() {
  const file = join(HOME, `.try-${process.pid}`);
  try { ensureFolders(); writeFileSync(file, ''); rmSync(file); return true; } catch { return false; }
}
