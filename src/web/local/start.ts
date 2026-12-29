// Starts the demo inside this page, with an invented learner to look around.
import { mergeAll } from '../../core/backup.ts';
import type { Mark } from '../../shared/cues.ts';
import type { Pack } from '../../shared/schema.ts';
import { sampleBackup, sampleChat } from '../../shared/sample.ts';
import { place } from '../lib/place.ts';
import { demoApp, type Spoken } from './app.ts';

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

export async function startDemo() {
  const packs = await Promise.all(Object.values(LESSONS).map(load => load())), app = await demoApp({ packs, audio: recordedLines() });
  mergeAll(app.db, sampleBackup());
  app.db.local.set('chat', { messages: sampleChat(), undo: [] });
  Object.assign(place, { inPage: true, send: app.request } satisfies Partial<typeof place>);
}
