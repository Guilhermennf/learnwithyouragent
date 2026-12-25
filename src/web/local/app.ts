// The app without a server. The same routes as on a computer answer inside this page, on a database that lives in this browser.
import { agents } from '../../core/agents.ts';
import { appRoutes, missing } from '../../core/api.ts';
import { openDb } from '../../core/db.ts';
import type { Mark } from '../../shared/cues.ts';
import { voiceKey } from '../../shared/hash.ts';
import type { Pack } from '../../shared/schema.ts';
import { openRouter } from './openrouter.ts';
import { openMemory } from './sqlite.ts';
import { saver, type Store } from './store.ts';

const DATABASE = 'data.db', RECORDING = 'recordings/', WEEK = 7 * 86_400_000;
const TYPES: Record<string, string> = { webm: 'audio/webm', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', aac: 'audio/aac' };

export type Spoken = { url: string; marks: Mark[] };
type Options = {
  store: Store; packs: Pack[];
  /** The recorded lines of the starter lessons, by the name of their file. */ audio?: Promise<Map<string, Spoken>>;
  /** Called with the reason when changes could not be written, and with null when they are safe again. */ onProblem?: (problem: Error | null) => void;
  /** Waits until OpenRouter sends the learner back, and gives the key. */ signIn?: (signal: AbortSignal) => Promise<string>;
  sample?: boolean;
};

export async function localApp({ store, packs, audio = Promise.resolve(new Map()), onProblem = () => {}, signIn, sample = false }: Options) {
  const names = new Set((await store.names()).filter(n => n.startsWith(RECORDING)).map(n => n.slice(RECORDING.length)));
  let written = () => {};
  const sqlite = await openMemory(await store.get(DATABASE), () => written());
  const saving = saver(() => store.set(DATABASE, sqlite.file()), onProblem);
  const db = openDb(sqlite), router = openRouter(), agent = agents(db, [router.adapter]);
  written = saving.soon;

  const { app, jobs } = appRoutes(db, packs, {
    on: 'website', agents: agent,
    // The recorded voice of the starter lessons, and the voice of the browser for everything else.
    voice: { status: () => ({ speech: false, transcribe: false, loading: false }), speak: async (text, _, fallback) => (await audio).get(await voiceKey(text, fallback)) ?? null },
    recordings: {
      has: name => names.has(name),
      save: async (name, bytes) => { await store.set(RECORDING + name, bytes); names.add(name); },
      remove: name => { names.delete(name); return store.remove(RECORDING + name); },
      send: async (c, name) => { const bytes = await store.get(RECORDING + name); return bytes ? c.body(bytes, 200, { 'Content-Type': TYPES[name.split('.').pop()!] ?? 'application/octet-stream' }) : missing(c); },
    },
    // YouTube answers no questions from other websites. The player on the page knows the title, see ClipPlayer.
    youtube: { lookup: async () => ({ title: 'YouTube video', channel: '' }), search: async () => [] },
    anki: { profiles: () => [], readProfile: () => Promise.reject(new Error('A website cannot open the Anki on your computer.')), readPackage: async file => (await import('./anki.ts')).readAnki(file) },
    setup: () => ({ here: true }),
    check: changes => (changes.syncDir ? 'A website cannot use a folder on your computer.' : null),
    state: () => ({ sample, backupDue: !sample && backupDue() }),
  });

  /** Some browsers clear a website that was not opened for a week. After a week with new talks, the app asks for a backup. */
  const backupDue = () => {
    const safe = db.local.get<number>('lastBackup') ?? 0, first = db.get<{ at: number | null }>('SELECT min(created_at) at FROM talks WHERE deleted_at IS NULL AND created_at > ?', safe)!.at;
    return first !== null && Date.now() - Math.max(first, safe) > WEEK;
  };

  const connect = async (key: string) => { router.connect(key); return (await agent.list(true)).find(a => a.id === 'openrouter'); };
  app.post('/api/agents/openrouter/sign-in', c => signIn ? c.json(jobs.start('Waiting for OpenRouter', async ctx => connect(await signIn(ctx.signal)), 'Say yes in the window that opened. If you closed it, cancel and try again.')) : missing(c));
  app.post('/api/agents/openrouter/sign-out', async c => { router.disconnect(); await agent.list(true); return c.json({ ok: true }); });
  app.all('/api/*', missing);

  return { db, request: (path: string, init?: RequestInit) => Promise.resolve(app.request(path, init)), flush: saving.flush, forget: saving.forget, connect };
}
export type LocalApp = Awaited<ReturnType<typeof localApp>>;
