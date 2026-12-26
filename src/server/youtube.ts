import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Found } from '../core/clips.ts';
import { HintError } from '../core/jobs.ts';
import { t } from '../shared/i18n.ts';
import { findBin } from './bin.ts';

const run = promisify(execFile);

/** Public, key-free lookup. Also proves that a video id is real and may be embedded. */
export async function lookup(id: string): Promise<{ title: string; channel: string } | null> {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res) throw new HintError(t('YouTube did not answer.'), t('Check your internet connection, then try again.'));
  if (!res.ok) return null;
  const j = await res.json() as { title: string; author_name: string };
  return { title: j.title.slice(0, 200), channel: j.author_name.slice(0, 100) };
}

/** Uses yt-dlp when it is installed, only to list search results. */
export async function search(query: string, signal: AbortSignal): Promise<Found[]> {
  const bin = findBin('yt-dlp');
  if (!bin) return [];
  const { stdout } = await run(bin.file, [...bin.prefix, `ytsearch8:${query}`, '--flat-playlist', '--no-warnings', '--print', '%(id)s\t%(duration)s\t%(channel)s\t%(title)s'], { signal, timeout: 30_000, windowsHide: true, encoding: 'utf8' }).catch(() => ({ stdout: '' }));
  return stdout.split('\n').map(l => l.trim().split('\t')).filter(p => p.length >= 4 && /^[\w-]{11}$/.test(p[0]))
    .map(([id, s, channel, ...title]) => ({ id, seconds: Number(s) || 0, channel, title: title.join(' ') })).filter(v => v.seconds >= 60 && v.seconds <= 1500);
}
