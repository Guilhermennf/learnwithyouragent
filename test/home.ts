// Import this first in every test: it points the app at an empty folder and hides the agents installed on this computer.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after } from 'node:test';
import type { Lesson, Profile } from '../src/shared/schema.ts';

export const home = mkdtempSync(join(tmpdir(), 'learnwithyouragent-test-'));
process.env.LEARNWITHYOURAGENT_HOME = home;
process.env.PATH = process.env.Path = '';
process.env.HOME = process.env.USERPROFILE = home; // programs are also looked for in .local/bin of the home folder
after(() => { try { rmSync(home, { recursive: true, force: true }); } catch { /* Windows may still hold the database for a moment */ } });

/** Puts a stand-in for a real program on the PATH, or into another folder: a small script that answers to the same name. */
export function standIn(command: string, code: string, folder?: string) {
  const dir = folder ?? mkdtempSync(join(home, 'fake bin ')), before = process.env.PATH;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${command}.cjs`), code);
  if (process.platform === 'win32') writeFileSync(join(dir, `${command}.cmd`), `@"%~dp0\\${command}.cjs" %*`);
  else writeFileSync(join(dir, command), `#!${process.execPath}\n${code}`, { mode: 0o755 });
  if (!folder) process.env.PATH = [dir, before].filter(Boolean).join(delimiter);
  return { dir, remove: () => { process.env.PATH = before; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}

export const profile: Profile = {
  subject: 'English for software engineers', packId: 'english-for-software-engineers', target: { code: 'en-US', name: 'English' }, native: { code: 'pt-BR', name: 'Portuguese' },
  level: 'B2', purposes: ['software'], explain: 'target', struggles: ['freeze'], goal: 'Work in an international team', stuck: '', role: 'Full-stack developer', topics: [], minutes: 30, sessionsPerUnit: 5,
};

export const lesson: Lesson = {
  title: 'Test topic', outcome: 'Explain it',
  scenes: [
    { kind: 'title', heading: 'Start', items: [], right: [], labels: [], say: 'You open the call. Everyone waits for you.' },
    { kind: 'points', heading: 'Two ideas', items: ['Main point first', 'One example'], right: [], labels: [], say: 'Say the main point first. Then give one example.' },
    { kind: 'recap', heading: 'Your turn', items: ['Point', 'Example', 'Question'], right: [], labels: [], say: 'Point, example, question. Now you.' },
  ],
  phrases: ['The main point is that we ship on Friday.', 'For example, the login page is already live.', 'Does that answer your question?'].map(text => ({ situation: 'You explain a plan', gap: '', text, tip: '' })),
  talk: { prompt: 'Explain the plan.', points: ['Point', 'Example'], seconds: 60 },
  roleplay: { scenario: 'A colleague asks.', partner: 'A colleague', opening: 'What is the plan?', goals: ['Answer first'] },
  followUps: ['Why Friday?'],
};
