import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { direction } from '../../shared/i18n.ts';
import type { AgentStatus, AppState, Job } from '../../shared/schema.ts';
import { api, ApiError, follow } from './api.ts';
import { checkUsage } from './usage.ts';

type App = { state: AppState; refresh: () => Promise<void>; toast: (text: string) => void };
const AppContext = createContext<App | null>(null);
export const useApp = () => useContext(AppContext)!;

export function AppProvider({ children, pair, loading }: { children: ReactNode; pair: ReactNode; loading: (error: ApiError | null) => ReactNode }) {
  const [state, setState] = useState<AppState | null>(null), [error, setError] = useState<ApiError | null>(null), [note, setNote] = useState('');
  const asked = useRef(0); // an older answer that arrives late must not replace a newer one
  const refresh = useCallback(async () => { const id = ++asked.current; try { const s = await api<AppState>('/state'); if (id === asked.current) { setState(s); setError(null); } } catch (e) { if (id === asked.current) setError(e as ApiError); } }, []);
  useEffect(() => {
    void refresh();
    // Your agent may have added cards or lessons over MCP while you were away.
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [refresh]);
  useEffect(() => { if (!note) return; const hide = setTimeout(() => setNote(''), 3500); return () => clearTimeout(hide); }, [note]);
  const value = useMemo(() => state && { state, refresh, toast: setNote }, [state, refresh]);
  if (error?.status === 401) return pair;
  if (!value) return loading(error);
  return <AppContext.Provider value={value}>{children}<div className="toast" role="status" data-open={!!note}>{note}</div></AppContext.Provider>;
}

/** The chat added topics or cards: every list that is open right now loads them. */
export const reloadLists = () => { dispatchEvent(new Event('lists')); };

/** `live` is for lists that the chat can change while they are on the screen. */
export function useData<T>(path: string | null, live = false) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState<ApiError | null>(null), asked = useRef(0);
  const load = useCallback(async () => { const id = ++asked.current; if (path) try { const d = await api<T>(path); if (id === asked.current) { setData(d); setError(null); } } catch (e) { if (id === asked.current) setError(e as ApiError); } }, [path]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!live) return; const again = () => void load(); addEventListener('lists', again); return () => removeEventListener('lists', again); }, [live, load]);
  return { data, error, reload: load, set: setData };
}

/** Runs one agent job at a time and keeps its status for <JobStatus>. */
export function useJob<T>() {
  const [job, setJob] = useState<Job | null>(null), [error, setError] = useState<ApiError | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = useCallback(async (start: () => Promise<Job>, onCancel?: () => void): Promise<T | null> => {
    setError(null);
    try { return await follow<T>(await start(), j => { if (alive.current) setJob(j); }); }
    catch (e) { if ((e as Error).message === 'Cancelled') onCancel?.(); else if (alive.current) setError(e as ApiError); return null; }
    finally { if (alive.current) setJob(null); void checkUsage(); }
  }, []);
  return { run, job, error, busy: !!job, clear: () => setError(null) };
}

/** Signing in happens in a window of the agent itself, never on our own screen. */
/** For a sentence in the language that the person learns, whatever language the page is in. */
export const useSaid = () => { const lang = useApp().state.profile?.target.code; return { lang, dir: lang && direction(lang) }; };

export function useSignIn() {
  const { run, ...rest } = useJob<AgentStatus>();
  return { ...rest, signIn: (agent: string) => run(() => api<Job>(`/agents/${agent}/sign-in`, { method: 'POST' })) };
}

export function useMedia(query: string) {
  const watch = useCallback((tell: () => void) => { const m = matchMedia(query); m.addEventListener('change', tell); return () => m.removeEventListener('change', tell); }, [query]);
  return useSyncExternalStore(watch, () => matchMedia(query).matches);
}

/* ---------- routes ---------- */

export const go = (path: string) => { location.hash = path; };
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => { const on = () => { setRoute(read()); scrollTo(0, 0); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return route;
}

/** Keyboard shortcuts that stay quiet while the learner is typing. */
export function useKeys(keys: Record<string, (() => void) | false | undefined>) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
      if (e.key === ' ' && /^(BUTTON|A|SUMMARY)$/.test(t.tagName)) return; // space already presses the focused button
      const action = latest.current[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (action) { e.preventDefault(); action(); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);
}
