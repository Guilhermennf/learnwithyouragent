import { existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

export type Bin = { file: string; prefix: string[] };

/**
 * Finds a program without ever going through a shell. On Windows, npm installs `.cmd` shims that can only run
 * inside a shell, so the shim is read and the script it points to is started directly.
 */
export function findBin(command: string, path = process.env.PATH ?? ''): Bin | null {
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
