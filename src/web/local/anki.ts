// Anki files on the website. Loaded only when somebody imports one.
import { Decompress } from 'fzstd';
import { collectionIn, readCollection } from '../../core/anki.ts';
import { readFrom } from './sqlite.ts';

/** Anki packs its newest files with zstd. Counted while unpacking, so a broken file cannot fill the memory. */
function unzstd(bytes: Uint8Array, limit: number) {
  const parts: Uint8Array[] = [];
  let size = 0, at = 0;
  new Decompress(part => { size += part.length; if (size > limit) throw new Error('This Anki file is too large to import.'); parts.push(part); }).push(bytes, true);
  const out = new Uint8Array(size);
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const readAnki = async (file: Uint8Array) => readFrom(collectionIn(file, unzstd), readCollection);
