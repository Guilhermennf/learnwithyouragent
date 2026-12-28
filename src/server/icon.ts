// The icon on the desktop: people open the app with a double-click. Nobody has to find a folder again, or know what a terminal is.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { DB } from '../core/db.ts';
import { HintError } from '../core/jobs.ts';
import { t } from '../shared/i18n.ts';
import { quote } from './agent/terminal.ts';
import { CLI, paths, ROOT } from './paths.ts';

const NAME = 'Learn With Your Agent', run = promisify(execFile);
/** The built app has its pictures next to the page. Before the first build they are only in their own folder. */
const picture = (file: string) => [join(paths.web, file), join(ROOT, 'public', file)].find(f => existsSync(f)) ?? '';

/** The update button puts versions next to each other. Their folders come and go, and only the start file beside them stays. */
const beside = join(ROOT, '..', '..'), updated = basename(ROOT) === 'app' && existsSync(join(beside, 'newest.txt'));

/** What people double-click in the folder of the app. In a download it is one folder higher, and a package from npm has none. */
export function startFile() {
  const name = process.platform === 'win32' ? 'start.cmd' : 'start.command';
  return [...(updated ? [join(beside, name)] : []), ...(basename(ROOT) === 'app' ? [join(ROOT, '..', name)] : []), join(ROOT, name)].find(f => existsSync(f));
}

/** What another program runs to talk to the app. It still has to work after an update. Without "call", cmd would take the quotes away from a path with an & or a bracket. */
export function mcpCommand() {
  if (updated) return `${process.platform === 'win32' ? 'cmd /c call ' : ''}"${startFile()}" mcp`;
  return existsSync(join(ROOT, 'node')) ? `"${process.execPath}" "${join(ROOT, 'scripts', 'start.js')}" mcp` : `"${process.execPath}" --disable-warning=ExperimentalWarning "${CLI}" mcp`;
}

/** Only Windows itself can write a shortcut. The usual way breaks when a folder has letters of another alphabet, so its shell gets an empty shortcut and fills it in. */
const SHORTCUT = `
  $ErrorActionPreference = 'Stop'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  $folder = if ($env:ICON_DESKTOP) { $env:ICON_DESKTOP } else { [Environment]::GetFolderPath('Desktop') }
  $file = Join-Path $folder '${NAME}.lnk'
  [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String('${Buffer.from('4c0000000114020000000000c000000000000046'.padEnd(160, '0'), 'hex').toString('base64')}'))
  $link = (New-Object -ComObject Shell.Application).NameSpace($folder).ParseName('${NAME}.lnk').GetLink
  $link.Path = $env:ICON_START
  $link.SetIconLocation($env:ICON_PICTURE, 0)
  $link.ShowCommand = 1
  $link.Save()
  [Console]::Out.Write($file)`;

async function windows(start: string, desktop = '') {
  const shell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const env = { ...process.env, ICON_DESKTOP: desktop, ICON_START: start, ICON_PICTURE: picture('icon.ico') }; // a path can hold any sign, so it never becomes a part of the command
  return (await run(shell, ['-NoProfile', '-NonInteractive', '-Command', SHORTCUT], { env, windowsHide: true, timeout: 30_000 })).stdout;
}

async function mac(start: string, desktop = join(homedir(), 'Desktop')) {
  const file = join(desktop, `${NAME}.command`);
  await program(file, `#!/bin/bash\n# Opens the app, which is in another folder. You can move this file, or delete it.\nexec ${quote(start)}\n`);
  // It works with any picture. This one only looks better than the one that every script has.
  await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); function run([picture, file]) { $.NSWorkspace.sharedWorkspace.setIconForFileOptions($.NSImage.alloc.initWithContentsOfFile(picture), file, 0); }', picture('icon-512.png'), file], { timeout: 30_000 }).catch(() => {});
  return file;
}

/** Every Linux has a menu of programs, and most have a desktop too. Both read the same small file. */
async function linux(start: string, desktop?: string) {
  const command = start.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%');
  const entry = ['[Desktop Entry]', 'Type=Application', `Name=${NAME}`, `Exec="${command}"`, `Icon=${picture('icon-512.png')}`, 'Terminal=true', 'Categories=Education;', ''].join('\n');
  const menu = join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'applications'), screen = await run('xdg-user-dir', ['DESKTOP']).then(r => r.stdout.trim(), () => '');
  const files = (desktop ? [desktop] : [menu, ...(screen && screen !== homedir() && existsSync(screen) ? [screen] : [])]).map(folder => join(folder, 'learnwithyouragent.desktop'));
  for (const file of files) { await mkdir(dirname(file), { recursive: true }); await program(file, entry); await run('gio', ['set', file, 'metadata::trusted', 'true']).catch(() => {}); } // GNOME asks for this mark
  return files.at(-1)!;
}

/** A Mac may first ask the person whether the app can use the desktop, so the app must not stand still for it. */
async function program(file: string, text: string) { await writeFile(file, text); await chmod(file, 0o755); }

/** Only for the app that people open with a double-click. An icon always opens the usual port and folder, so for any other app it would open the wrong one. */
export function desktopIcon(db: DB, { start = startFile(), desktop, root = ROOT }: { start?: string; /** other folders, for tests */ desktop?: string; root?: string } = {}) {
  const known = () => db.local.get<{ file: string; start: string; /** the version whose picture it shows */ root?: string }>('icon');
  /** Resolves to the file on the desktop, or to nothing when there is no file that it could open. */
  async function make() {
    if (!start) return;
    try {
      const file = await (process.platform === 'win32' ? windows : process.platform === 'darwin' ? mac : linux)(start, desktop);
      db.local.set('icon', { file, start, root });
      return file;
    } catch { throw new HintError(t('The icon could not be created.'), t('You can always open the app with this file: {file}', { file: start })); }
  }
  return {
    make,
    /** whether it is on the desktop, and null when there cannot be one */
    there: () => (start ? existsSync(known()?.file ?? '') : null),
    /** A new version is in a new folder. From then on, the icon has to open that one, or at least to show its picture, because the old folder goes. An icon that somebody deleted stays deleted. */
    follow: async () => { const icon = known(); if (start && icon && (icon.start !== start || icon.root !== root) && existsSync(icon.file)) await make(); },
  };
}
export type DesktopIcon = ReturnType<typeof desktopIcon>;
