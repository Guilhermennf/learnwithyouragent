// For pack authors: npm run pack -- <pack-id> [--audio]
// Asks your agent to write the lessons that are still missing in packs/<id>/pack.json. With --audio it also
// records every line with the natural voice (needs `npm run voice` and ffmpeg).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agents } from '../src/core/agents.ts';
import { findBin } from '../src/server/bin.ts';
import { coach, lessonPrompt } from '../src/core/prompts.ts';
import { ensureFolders, paths } from '../src/server/paths.ts';
import { connections } from '../src/server/agent/connections.ts';
import { programs } from '../src/server/agent/programs.ts';
import { openFile } from '../src/server/sqlite.ts';
import { voiceEngine } from '../src/server/voice.ts';
import { voiceKey } from '../src/shared/hash.ts';
import { LessonSchema, PackSchema, type Profile } from '../src/shared/schema.ts';
import { makeGap } from '../src/shared/text.ts';

const id = process.argv[2], audio = process.argv.includes('--audio');
const file = join(paths.packs, id ?? '', 'pack.json');
if (!id || !existsSync(file)) { console.error('Usage: npm run pack -- <pack-id> [--audio]'); process.exit(1); }
const read = () => PackSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
const write = (pack: unknown) => writeFileSync(file, `${JSON.stringify(PackSchema.parse(pack), null, 2)}\n`);

ensureFolders();
const pack = read(), db = openFile(paths.db), agent = agents(db, () => [...programs, ...connections(4747).adapters()]);
const reader: Profile = {
  subject: pack.title, packId: pack.id, target: pack.target, native: { code: 'und', name: 'not known, write for everyone' }, level: 'B1', purposes: pack.purposes, explain: 'target', struggles: ['freeze', 'structure'],
  goal: 'Work in a team that speaks this language every day', stuck: '', role: 'Works in this field', topics: [], minutes: 30, sessionsPerUnit: 5,
};

const todo = pack.topics.filter(t => !t.lesson);
console.log(`${pack.title}: ${todo.length} lessons to write.`);
await Promise.all([0, 1, 2].map(async () => {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const started = Date.now();
    try {
      const { data } = await agent.ask({ signal: new AbortController().signal, agent: () => {}, paste: () => Promise.reject(new Error('Pick a connected agent in Settings first.')) }, 'lesson', LessonSchema, coach(reader), lessonPrompt(reader, { ...t, notes: '' }));
      t.lesson = { ...data, phrases: data.phrases.map(p => ({ ...p, gap: makeGap(p.text, p.gap) })) };
      write(pack);
      console.log(`  ${t.id}: ${Math.round((Date.now() - started) / 1000)} s`);
    } catch (e) { console.error(`  ${t.id}: ${(e as Error).message}`); }
  }
}));

if (audio) {
  const ffmpeg = findBin('ffmpeg'), voice = voiceEngine();
  if (!voice.status().speech || !ffmpeg) { console.error('Audio needs the natural voice (npm run voice) and ffmpeg.'); process.exit(1); }
  const dir = join(paths.packs, id, 'audio');
  mkdirSync(dir, { recursive: true });
  const lines = pack.topics.flatMap(t => t.lesson ? [...t.lesson.scenes.map(s => s.say), ...t.lesson.phrases.map(p => p.text), t.lesson.roleplay.opening] : []);
  const marks: Record<string, unknown> = {};
  for (const [i, text] of lines.entries()) {
    const key = await voiceKey(text, pack.voice), out = join(dir, `${key}.mp3`), spoken = (await voice.speak(text, pack.voice, pack.voice))!;
    if (!existsSync(out)) execFileSync(ffmpeg.file, [...ffmpeg.prefix, '-loglevel', 'error', '-y', '-i', spoken.file, '-ac', '1', '-b:a', '40k', out]);
    marks[key] = spoken.marks.map(m => ({ text: m.text, start: Math.round(m.start * 100) / 100, end: Math.round(m.end * 100) / 100 }));
    if (i % 10 === 9) console.log(`  audio ${i + 1}/${lines.length}`);
  }
  for (const f of readdirSync(dir)) if (f.endsWith('.mp3') && !marks[f.slice(0, -4)]) unlinkSync(join(dir, f)); // lines that were rewritten
  writeFileSync(join(dir, 'marks.json'), JSON.stringify(marks));
  voice.stop();
}
db.close();
