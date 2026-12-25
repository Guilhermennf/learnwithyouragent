import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Recordings } from '../core/talks.ts';
import { paths } from './paths.ts';

export const recordingFile = (name: string) => join(paths.recordings, name);
export const recordingsFolder: Recordings = {
  has: name => existsSync(recordingFile(name)), save: (name, bytes) => writeFileSync(recordingFile(name), bytes), remove: name => unlinkSync(recordingFile(name)),
};
