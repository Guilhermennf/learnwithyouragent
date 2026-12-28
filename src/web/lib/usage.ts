// What the AI has used up. Every place that shows it looks at the same numbers.
import { useEffect, useSyncExternalStore } from 'react';
import type { Usage } from '../../shared/schema.ts';
import { api } from './api.ts';

let usage: Usage | null = null, timer: ReturnType<typeof setTimeout>, asked = 0;
const watchers = new Set<() => void>(), watch = (tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell); }; };
export const useUsage = () => useSyncExternalStore(watch, () => usage);

/** After every request, and later when the app says that it is worth it. Nobody looks at a hidden page, so it waits until somebody comes back. */
export async function checkUsage() {
  const id = ++asked;
  clearTimeout(timer);
  const now = await api<Usage | null>('/usage').catch(() => usage);
  if (id !== asked) return; // a newer question is on its way
  usage = now;
  for (const tell of watchers) tell();
  if (now && !document.hidden) timer = setTimeout(() => void checkUsage(), now.again);
}

/** Keeps the numbers fresh while the app is open. `of` is the AI in use: another one has other limits. */
export function useFreshUsage(of: string) {
  useEffect(() => {
    void checkUsage();
    const back = () => { if (!document.hidden) void checkUsage(); };
    document.addEventListener('visibilitychange', back);
    return () => { document.removeEventListener('visibilitychange', back); clearTimeout(timer); asked++; };
  }, [of]);
}
