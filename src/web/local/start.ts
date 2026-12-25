// Starts the app inside this page: the data of this browser, or an invented learner to look around.
import { mergeAll } from '../../core/backup.ts';
import type { Mark } from '../../shared/cues.ts';
import type { Pack } from '../../shared/schema.ts';
import { sampleBackup } from '../../shared/sample.ts';
import { place } from '../lib/place.ts';
import { localApp, type Spoken } from './app.ts';
import { readySignIn, waitForKey } from './signin.ts';
import { browserStore, memoryStore, type Store } from './store.ts';

const LESSONS = import.meta.glob<Pack>('../../../packs/*/pack.json', { import: 'default' });
const MARKS = import.meta.glob<Record<string, Mark[]>>('../../../packs/*/audio/marks.json', { import: 'default' });

/** The recorded lines are plain files next to the page: packs/<name>/audio/<hash of the line>.mp3 */
async function recordedLines() {
  const lines = new Map<string, Spoken>();
  for (const [file, load] of Object.entries(MARKS)) {
    const folder = file.match(/packs\/([^/]+)\//)![1];
    for (const [key, marks] of Object.entries(await load())) lines.set(key, { url: `/packs/${folder}/audio/${key}.mp3`, marks });
  }
  return lines;
}

/**
 * Two tabs with a copy of the same data would overwrite each other, so one tab has it at a time.
 * `take` pulls it over from another tab, which then stops saving.
 */
export async function hold(take: boolean, onLost: () => void): Promise<boolean> {
  if (!navigator.locks) return true;
  return new Promise(resolve => {
    let mine = false;
    navigator.locks.request('learnwithyouragent', take ? { steal: true } : { ifAvailable: true }, lock => {
      mine = !!lock; resolve(mine);
      return lock ? new Promise<void>(() => {}) : undefined; // held until this page closes
    }).catch(() => { if (mine) onLost(); else resolve(false); });
  });
}

export async function start({ sample, key, onProblem }: { sample: boolean; /** from OpenRouter, when this tab went there and came back */ key?: Promise<string>; onProblem: (problem: Error | null) => void }) {
  let store: Store = memoryStore();
  if (!sample) try { store = await browserStore(); } catch { onProblem(new Error('This browser does not let websites keep data.')); }
  const packs = await Promise.all(Object.values(LESSONS).map(load => load()));
  const app = await localApp({ store, packs, audio: recordedLines(), sample, onProblem, signIn: waitForKey });
  if (sample) mergeAll(app.db, sampleBackup());
  else {
    void navigator.storage?.persist?.().catch(() => false); // asks the browser not to clear this site by itself
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void app.flush(); });
    addEventListener('pagehide', () => void app.flush());
  }
  if (key) try { await app.connect(await key); app.db.settings.set({ agent: 'openrouter', model: '' }); } catch { /* the sign-in button is still there */ }
  readySignIn();
  Object.assign(place, {
    inPage: true, send: app.request,
    reset: async () => { app.forget(); for (const name of await store.names()) await store.remove(name); localStorage.removeItem('started'); location.href = '/'; },
  } satisfies Partial<typeof place>);
  return app;
}
