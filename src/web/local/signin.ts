// Connecting OpenRouter. It opens in its own window, so what the learner is doing here does not get lost. That window
// comes back to our address with a code and leaves it in the box below. A phone freezes the page behind a window, so the
// app looks into the box when it wakes up. The code works once, for ten minutes, and only together with the verifier,
// which never leaves the page that asked. The key itself is never written anywhere.
import { HintError } from '../../core/jobs.ts';
import { place } from '../lib/place.ts';
import { keyFor, newTicket, type Ticket } from './openrouter.ts';

type Answer = { code: string; state: string };
const slot = <T>(where: () => Storage, name: string) => ({
  name,
  get: (): T | null => { try { return JSON.parse(where().getItem(name) ?? 'null') as T | null; } catch { return null; } },
  set: (value: T | null) => { try { if (value) where().setItem(name, JSON.stringify(value)); else where().removeItem(name); } catch { /* a private window without storage */ } },
});
const box = slot<Answer>(() => localStorage, 'openrouter-code');
/** Only used when the browser allows no window. Then this tab goes to OpenRouter and has to remember its question. */
const trip = slot<Ticket & { screen: string }>(() => sessionStorage, 'openrouter-trip');

let next: Promise<Ticket> | null = null, ticket: Ticket | null = null, asked: Ticket | null = null;
/** Browsers only open a window right after a click, so the address has to be ready before the click. */
const prepare = () => { next ??= newTicket(`${location.origin}/`).then(t => (ticket = t)); };

export function readySignIn() {
  prepare();
  place.openSignIn = () => {
    asked = ticket; ticket = next = null; prepare();
    if (!asked || window.open(asked.url, '_blank', matchMedia('(pointer: fine)').matches ? 'popup,width=520,height=760' : '')) return;
    trip.set({ ...asked, screen: location.hash });
    location.assign(asked.url);
  };
}

export function waitForKey(signal: AbortSignal): Promise<string> {
  const mine = asked;
  if (!mine) throw new HintError('The sign-in was not ready yet.', 'Press the button again.');
  return new Promise((resolve, reject) => {
    const look = () => { const a = box.get(); if (a?.state === mine.state) { box.set(null); stop(); keyFor(a.code, mine.verifier).then(resolve, reject); } };
    const timer = setInterval(look, 1000), stop = () => { clearInterval(timer); removeEventListener('storage', look); document.removeEventListener('visibilitychange', look); };
    addEventListener('storage', look); document.addEventListener('visibilitychange', look);
    signal.addEventListener('abort', () => { stop(); reject(new Error('Cancelled')); }, { once: true });
  });
}

/** What this page is when OpenRouter sent it back: a window with news for the app, or the app itself after a trip. */
export type Return = { kind: 'window'; said: boolean; heard: Promise<void> } | { kind: 'trip'; key: Promise<string> } | null;
export function comingBack(): Return {
  const q = new URLSearchParams(location.search), code = q.get('code'), state = q.get('state'), mine = trip.get();
  trip.set(null);
  if (!code && !q.has('error') && !(mine && state)) return null;
  history.replaceState(null, '', `/${mine?.screen ?? ''}`); // the code does not stay in the history
  if (mine) return code && state === mine.state ? { kind: 'trip', key: keyFor(code, mine.verifier) } : null;
  if (!code || !state) return { kind: 'window', said: false, heard: new Promise(() => {}) };
  box.set({ code, state });
  // The app empties the box when it has the code.
  return { kind: 'window', said: true, heard: new Promise(resolve => addEventListener('storage', e => { if (e.key === box.name && !e.newValue) { resolve(); window.close(); } })) };
}
