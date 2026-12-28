import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

export type Bin = { file: string; prefix: string[] };

/**
 * Finds a program without ever going through a shell. On Windows, npm installs `.cmd` shims that can only run
 * inside a shell, so the shim is read and the script it points to is started directly.
 *
 * Installers like the one of Claude Code put their program into .local/bin of the home folder. The PATH of an app that
 * is already open does not know that folder yet, so it is always searched too.
 */
export function findBin(command: string, path = [process.env.PATH ?? '', join(homedir(), '.local', 'bin')].join(delimiter)): Bin | null {
  const windows = process.platform === 'win32';
  for (const dir of path.split(delimiter).filter(Boolean)) {
    const file = join(dir, windows ? `${command}.exe` : command);
    if (existsSync(file)) return { file, prefix: [] };
    const shim = join(dir, `${command}.cmd`);
    if (windows && existsSync(shim)) {
      const target = readFileSync(shim, 'utf8').match(/"%(?:~dp0|dp0%)\\?([^"]+\.(?:js|cjs|mjs|exe))"/i)?.[1];
      const full = target && join(dirname(shim), target);
      if (full && existsSync(full)) return full.endsWith('.exe') ? { file: full, prefix: [] } : { file: process.execPath, prefix: [full] };
    }
  }
  return null;
}

/** npm comes with Node.js. The npm on the PATH goes first, then the one next to the Node.js that runs this. */
export function findNpm(): Bin | null {
  const near = dirname(process.execPath), cli = join('node_modules', 'npm', 'bin', 'npm-cli.js');
  const file = [process.env.npm_execpath, join(near, cli), join(near, '..', 'lib', cli)].find(f => f?.endsWith('npm-cli.js') && existsSync(f));
  return findBin('npm') ?? (file ? { file: process.execPath, prefix: [file] } : null);
}
