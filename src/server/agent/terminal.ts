// Opens a real terminal window with one command in it, so nobody has to know what a terminal is.
// The window belongs to the program that runs in it. What is typed or shown there never passes through this app.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBin } from '../bin.ts';

export type Window = { /** Settles when the command is over and its window is gone. */ closed: Promise<void> };
type Start = { file: string; args: string[]; env: NodeJS.ProcessEnv; /** a file that disappears with the window */ script?: string };

/** Linux has no standard way to open a window. The first of these that is installed is used. */
const LINUX: [string, (title: string) => string[]][] = [
  ['gnome-terminal', t => ['--title', t, '--']], ['konsole', () => ['-e']], ['xfce4-terminal', t => ['--title', t, '-x']], ['ptyxis', t => ['--title', t, '--']], ['kitty', t => ['--title', t]],
  ['alacritty', t => ['--title', t, '-e']], ['foot', t => ['--title', t]], ['wezterm', () => ['start', '--']], ['x-terminal-emulator', () => ['-e']], ['xterm', t => ['-T', t, '-e']],
];

/** One word for a shell on a Mac or on Linux, whatever is in it. */
export const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/** The window closes by itself when the command worked. When it did not, it stays open, so the reason can be read. */
export function unixScript(command: string[], env: NodeJS.ProcessEnv, dir: string) {
  const keep = ['PATH', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'LEARNWITHYOURAGENT_HOME'].filter(k => env[k]); // macOS opens the window with a fresh environment
  return ['#!/bin/sh', `trap ${quote(`rm -rf -- ${quote(dir)}`)} EXIT`, "trap 'exit 1' HUP INT TERM", ...keep.map(k => `export ${k}=${quote(env[k]!)}`), 'clear',
    `${command.map(quote).join(' ')} || { printf '\\nPress Enter to close this window. '; read -r _; }`, ''].join('\n');
}

/** cmd has no safe way to quote a path, and a Windows user name can hold any letter. So the command travels in variables that are only read once the line has been understood. */
export function windowsStart(title: string, command: string[], env: NodeJS.ProcessEnv): Start {
  const vars = Object.fromEntries(command.map((part, i) => [`WINDOW_${i}`, part])), line = command.map((_, i) => `"!WINDOW_${i}!"`).join(' ');
  return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"start "${title.replace(/[^\w ]/g, '')}" /wait "%ComSpec%" /d /v:on /s /c "${line} || pause""`], env: { ...env, ...vars } };
}

function unixStart(title: string, command: string[], env: NodeJS.ProcessEnv): Start | null {
  const mac = process.platform === 'darwin', terminal = mac ? undefined : LINUX.map(([name, args]) => ({ bin: findBin(name), args })).find(t => t.bin);
  if (!mac && (!terminal || !(env.DISPLAY || env.WAYLAND_DISPLAY))) return null; // over SSH there is no screen to open a window on
  const dir = mkdtempSync(join(tmpdir(), 'learnwithyouragent-window-')), script = join(dir, `${title}.command`);
  writeFileSync(script, unixScript(command, env, dir), { mode: 0o700 });
  return mac ? { file: 'open', args: [script], env, script } : { file: terminal!.bin!.file, args: [...terminal!.args(title), 'sh', script], env, script };
}

/** Resolves to null when this computer cannot open a window. */
export async function openWindow(title: string, command: string[], env: NodeJS.ProcessEnv): Promise<Window | null> {
  const windows = process.platform === 'win32', start = windows ? windowsStart(title, command, env) : unixStart(title, command, env);
  if (!start) return null;
  const child = spawn(start.file, start.args, { env: start.env, stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true, detached: !windows });
  const closed = new Promise<void>(resolve => {
    // Many terminals hand the window to a program that is already running and end at once, so their own end says nothing.
    child.once('exit', code => { if (windows || code) resolve(); });
    if (start.script) { const look = setInterval(() => { if (!existsSync(start.script!)) { clearInterval(look); resolve(); } }, 700); look.unref(); }
  });
  const opened = await new Promise<boolean>(resolve => { child.once('spawn', () => resolve(true)); child.once('error', () => resolve(false)); });
  child.unref();
  return opened ? { closed } : null;
}
