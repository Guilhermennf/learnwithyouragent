import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PackSchema, type Pack } from '../shared/schema.ts';
import { paths } from './paths.ts';

/** Starter lessons: every folder in packs/ with a pack.json. */
export function loadPacks(): Pack[] {
  if (!existsSync(paths.packs)) return [];
  return readdirSync(paths.packs, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(paths.packs, d.name, 'pack.json')))
    .map(d => PackSchema.parse(JSON.parse(readFileSync(join(paths.packs, d.name, 'pack.json'), 'utf8'))));
}
