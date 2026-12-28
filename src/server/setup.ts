// `setup`: the learner's own AI asks the first questions. Without anything else this command explains to that AI what to do,
// and `setup save` takes the answers. So the request that people copy stays short, and it always fits the version they have.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { agents, parseAnswer, type Adapter } from '../core/agents.ts';
import type { DB } from '../core/db.ts';
import { planStore } from '../core/plan.ts';
import { setupGuide } from '../core/prompts.ts';
import { packFor, topicStore } from '../core/topics.ts';
import { languageOf } from '../shared/languages.ts';
import { AnswersSchema, ProfileSchema, type Answers, type Pack, type Plan } from '../shared/schema.ts';
import { connections } from './agent/connections.ts';
import { programs } from './agent/programs.ts';
import { openWindow } from './agent/terminal.ts';
import { startFile, type DesktopIcon } from './icon.ts';
import { address, openBrowser, running } from './open.ts';
import { CLI, HOME, paths } from './paths.ts';

const FILE = join(HOME, 'answers.json');
/** A name with an accent does not survive every shell on Windows, and the name of a person is part of these paths. */
const short = (path: string) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length).replaceAll('\\', '/')}` : path);

/** PowerShell reads a command that begins with a quote as a text, and most AIs on Windows use PowerShell. */
export function commandLine(parts: string[], windows = process.platform === 'win32') {
  const line = parts.map(p => (/^[\w:\\/.-]+$/.test(p) ? p : `"${p}"`)).join(' ');
  return windows && line.startsWith('"') ? `& ${line}` : line;
}
/** What an AI has to run on this computer. The first screen of the app puts it into the request that people copy. */
export const setupCommand = () => { const start = startFile(); return commandLine([...(start ? [start] : [process.execPath, CLI]), 'setup']); };

/** Whether an AI runs this in a sandbox. There the app would be another user, without the internet and without the sign-in of the person. */
export function sandboxed(env: Record<string, string | undefined> = process.env, user?: string) {
  if (user === undefined) try { user = userInfo().username; } catch { user = ''; }
  return /^CodexSandbox/i.test(user) || !!(env.CODEX_SANDBOX || env.SBX_NONET_ACTIVE); // Codex on Windows, on a Mac, and on Windows without an administrator
}

/** Not every shell writes UTF-8. The ones on Windows have ideas of their own. */
export function readText(file: string) {
  const bytes = readFileSync(file);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** The language of the tips is also the language of the plan. */
const tips = ({ explain, level }: Answers) => explain ?? (level === 'A1' || level === 'A2' ? 'native' : 'target');

/** These languages can fill a page with the letters A to Z. In every other one that we know, a long text without another letter has lost its accents. */
const PLAIN = ['en', 'nl', 'id', 'it'];
function lostLetters(a: Answers) {
  const language = languageOf(a[tips(a)].code), { summary = '', focus = [], units = [] } = a.plan ?? {};
  const text = [summary, ...focus.flatMap(f => [f.name, f.why]), ...units.flatMap(u => [u.title, u.why, u.outcome])].join(' ');
  return language && !PLAIN.includes(language.code.slice(0, 2)) && text.length > 300 && !/[^\P{L}a-zA-Z]/u.test(text) ? language.name : null;
}

/** Saves what the AI wrote down. A plan is part of it, otherwise the learner gets the one that needs no AI. */
export function saveAnswers(db: DB, packs: Pack[], answers: Answers): Plan {
  const { agent, plan, explain: _, icon: __, ...given } = answers, old = db.kv.get<{ sessionsPerUnit?: number }>('profile');
  const p = ProfileSchema.parse({ ...given, native: languageOf(given.native.code) ?? given.native, target: languageOf(given.target.code) ?? given.target, explain: tips(answers), sessionsPerUnit: old?.sessionsPerUnit ?? 5 });
  return db.tx(() => {
    db.kv.set('profile', { ...p, packId: packFor(packs, p, plan?.units.map(u => u.topicId)) });
    db.settings.set({ agent, model: '' });
    const plans = planStore(db, topicStore(db, packs));
    return plans.save(plan ?? plans.starter(p), plan ? 'setup' : 'starter');
  });
}

/**
 * Starts the app like a double-click does, in a window that belongs to nobody else. As a child of this command, it would
 * be gone as soon as the AI that ran the command is closed.
 */
async function openApp(port: number, file?: string): Promise<boolean> {
  const alone = { detached: true, stdio: 'ignore' } as const;
  if (file && process.platform !== 'linux') spawn(process.platform === 'win32' ? 'explorer.exe' : 'open', [file], alone).on('error', () => {}).unref();
  else {
    const command = [process.execPath, CLI, '--port', String(port)];
    if (!await openWindow('Learn With Your Agent', command, process.env)) spawn(command[0], command.slice(1), alone).on('error', () => {}).unref();
  }
  for (let i = 0; i < 60; i++) { await sleep(500); if (await running(port)) return true; }
  return false;
}

type Options = { /** "save", or the path of another file */ file?: string; port: number; /** nobody asked for another port or another folder */ usual: boolean; open: boolean; say?: (text: string) => void; icon?: DesktopIcon; /** stand-ins, for tests */ adapters?: () => Adapter[] };

/**
 * Resolves to false when the AI has to correct something. An AI reads what this prints, so it is always in English.
 * Without a database the command runs where it must not write. Then it still explains everything, but it saves nothing.
 */
export async function setup({ db, packs }: { db: DB | null; packs: Pack[] }, { file, port, usual, open, say = console.log, icon, adapters }: Options): Promise<boolean> {
  if (!file) { say(setupGuide({ file: short(FILE), lessons: packs.flatMap(p => p.topics), again: db ? !!db.kv.get('profile') : existsSync(paths.db) })); return true; }
  if (!db) { say(`Nothing saved: this command runs in a sandbox, or something else keeps it from writing to ${short(HOME)}. The app needs that folder, the internet and a window of its own. Tell the person that in simple words, ask for permission to run this command outside of the sandbox, and run it again there.`); return false; }
  const full = file === 'save' ? FILE : resolve(file.replace(/^~(?=[\\/])/, () => homedir()));
  if (!existsSync(full)) { say(`Nothing saved: there is no file ${short(full)}. Write the answers into ${short(FILE)} and run "setup save". Run "setup" alone to read what belongs into it.`); return false; }
  let raw: unknown;
  try { raw = parseAnswer(readText(full)); } catch { say(`Nothing saved: ${short(full)} is not valid JSON. Correct it and run this again.`); return false; }
  const { success, data, error } = AnswersSchema.safeParse(raw);
  if (!success) { say(`Nothing saved, because this does not fit yet:\n${z.prettifyError(error)}\n\nCorrect ${short(full)} and run this again.`); return false; }
  const lost = lostLetters(data);
  if (lost) { say(`Nothing saved: the plan is in ${lost}, but without a single accent or special letter. The person reads it in the app. Write ${short(full)} again with the right letters, as UTF-8, and run this again.`); return false; }

  const plan = saveAnswers(db, packs, data), all = await agents(db, adapters ?? (() => [...programs, ...connections(port).adapters()])).list(true);
  const ai = all.find(a => a.id === data.agent && a.state !== 'missing') ?? all.find(a => a.state === 'ready' && a.id !== 'manual');
  if (ai?.id !== data.agent) db.settings.set({ agent: 'auto' }); // the one it named is not on this computer
  if (full === FILE) rmSync(FILE);

  const made = data.icon && await icon?.make().catch(() => undefined), already = await running(port), start = startFile();
  if (already && open) openBrowser(address(port));
  const here = already || (open && await openApp(port, usual ? start : undefined));
  say([
    `Saved. The plan: ${plan.units.map((u, i) => `${i + 1}. ${u.title}`).join(', ')}.`,
    here ? `The app is running and opens in the browser. If no page appears, the person can open ${address(port)} there.` : open ? `The app did not answer yet. Ask the person to open ${start ? short(start) : 'it'}.` : 'The app was not opened, because of --no-open.',
    !ai ? 'No AI is connected to the app yet. Lessons, recordings and cards work without one, corrections do not. In the app, under Settings, the person can connect ChatGPT, Claude, a free AI from OpenRouter or one that runs on this computer. That is one button and a sign-in on the official page.'
      : ai.state === 'ready' ? `The AI inside the app is ${ai.label}, and it is ready.` : `The AI inside the app is ${ai.label}, but it is signed out there. As soon as the app needs it, a button opens the official sign-in.`,
    '',
    `Tell the person: press the large button on the page to begin the first session, and allow the microphone when the browser asks. The app runs in a window with its name, and closing that window stops the app.${made ? ' From now on, a double-click on the icon "Learn With Your Agent" on the desktop opens the app.' : start ? ` The next time they open the app with ${short(start)}.` : ''}`,
  ].join('\n'));
  return true;
}
