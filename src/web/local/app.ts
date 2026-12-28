// The demo of the website: the same routes as on a computer, answering inside this page. Everything is in memory, so
// closing the page forgets it. There is no AI behind it, because every learner brings their own.
import { agents, type Adapter } from '../../core/agents.ts';
import { appRoutes, missing } from '../../core/api.ts';
import { openDb } from '../../core/db.ts';
import { HintError } from '../../core/jobs.ts';
import type { Mark } from '../../shared/cues.ts';
import { voiceKey } from '../../shared/hash.ts';
import { t } from '../../shared/i18n.ts';
import type { Pack } from '../../shared/schema.ts';
import { openMemory } from './sqlite.ts';

const TYPES: Record<string, string> = { webm: 'audio/webm', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', aac: 'audio/aac' };

const nobody: Adapter = {
  id: 'demo', label: 'Demo', status: async () => ({ id: 'demo', label: t('Your AI'), state: 'ready', detail: '' }),
  /** Invented, so that visitors see what the app would tell them about their own AI. */
  limits: async () => [{ used: 34, minutes: 300, resets: Date.now() + 2.5 * 3_600_000 }, { used: 21, minutes: 7 * 24 * 60, resets: Date.now() + 4 * 86_400_000 }],
  ask: async () => { throw new HintError(t('This demo has no AI behind it.'), t('In the app, your own AI answers here. To see what it says, open Progress and look at a talk.')); },
};

export type Spoken = { url: string; marks: Mark[] };
type Options = { packs: Pack[]; /** the recorded lines of the ready-made lessons, by the name of their file */ audio?: Promise<Map<string, Spoken>>; adapters?: Adapter[] };

export async function demoApp({ packs, audio = Promise.resolve(new Map()), adapters = [nobody] }: Options) {
  const recordings = new Map<string, Uint8Array<ArrayBuffer>>(), db = openDb(await openMemory());
  const { app } = appRoutes(db, packs, {
    on: 'demo', agents: agents(db, () => adapters),
    // The recorded voice of the ready-made lessons, and the voice of the browser for everything else.
    voice: { status: () => ({ speech: false, transcribe: false, loading: false }), speak: async (text, _, fallback) => (await audio).get(await voiceKey(text, fallback)) ?? null },
    recordings: {
      has: name => recordings.has(name),
      save: async (name, bytes) => { recordings.set(name, bytes); },
      remove: async name => { recordings.delete(name); },
      send: (c, name) => { const bytes = recordings.get(name); return bytes ? c.body(bytes, 200, { 'Content-Type': TYPES[name.split('.').pop()!] ?? 'application/octet-stream' }) : missing(c); },
    },
    // YouTube answers no questions from other websites. The player on the page knows the title, see ClipPlayer.
    youtube: { lookup: async () => ({ title: 'YouTube', channel: '' }), search: async () => [] },
    anki: { profiles: () => [], readProfile: () => Promise.reject(new Error('Not in the demo.')), readPackage: () => Promise.reject(new Error('Not in the demo.')) },
    setup: () => ({ here: true }),
    check: changes => (changes.syncDir ? 'Not in the demo.' : null),
  });
  app.all('/api/*', missing);
  return { db, request: (path: string, init?: RequestInit) => Promise.resolve(app.request(path, init)) };
}
