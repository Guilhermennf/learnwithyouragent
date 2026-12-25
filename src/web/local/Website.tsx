// The frame of the website: the welcome page, then the same app as on a computer, running inside this page.
import '../styles/site.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Logo, Problem } from '../components/ui.tsx';
import { go, useRoute } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';
import { place } from '../lib/place.ts';
import type { LocalApp } from './app.ts';
import { comingBack } from './signin.ts';
import { Welcome } from './Welcome.tsx';

// A private window can refuse storage. Then the app still works, and only forgets which page you were on.
const flag = (where: () => Storage, name: string) => ({
  get: () => { try { return !!where().getItem(name); } catch { return false; } },
  set: (on: boolean) => { try { if (on) where().setItem(name, '1'); else where().removeItem(name); } catch { /* see above */ } },
});
const started = flag(() => localStorage, 'started'), sampling = flag(() => sessionStorage, 'sample');

type Mode = 'none' | 'sample' | 'mine';
type View = 'closed' | 'opening' | 'open' | 'elsewhere' | 'lost';

const back = comingBack(); // read once, before the first screen, because it also cleans the address

export function Website({ children }: { children: ReactNode }) {
  const [screen] = useRoute(), [mode, setMode] = useState<Mode>(() => (sampling.get() ? 'sample' : started.get() ? 'mine' : 'none')), [view, setView] = useState<View>('closed'), [problem, setProblem] = useState<Error | null>(null), [broken, setBroken] = useState<Error | null>(null);
  const running = useRef<Mode>('none'), app = useRef<LocalApp | null>(null);

  const open = async (wanted: Mode, take = false) => {
    if (wanted === 'none' || running.current === wanted) return;
    if (running.current !== 'none') { location.hash = ''; location.reload(); return; } // a page only ever opens one set of data
    running.current = wanted; setView('opening');
    try {
      const { hold, start } = await import('./start.ts');
      // Another tab took the data over: from now on this one must not write a single byte.
      const lost = () => { app.current?.forget(); place.send = () => new Promise(() => {}); setView('lost'); };
      if (wanted === 'mine' && !await hold(take, lost)) { running.current = 'none'; setView('elsewhere'); return; }
      app.current = await start({ sample: wanted === 'sample', key: back?.kind === 'trip' ? back.key : undefined, onProblem: setProblem });
      setView('open');
    } catch (e) { setBroken(e as Error); }
  };
  const choose = (wanted: Mode) => { sampling.set(wanted === 'sample'); if (wanted === 'mine') started.set(true); setMode(wanted); go('/'); void open(wanted); };
  place.startOwn = () => choose('mine');

  useEffect(() => { if (back?.kind === 'window') return; if (screen === 'try') choose('sample'); else void open(mode); }, [screen === 'try']);

  if (back?.kind === 'window') return <SignedIn said={back.said} heard={back.heard} />;
  if (mode === 'none' || screen === 'welcome') return <Welcome again={started.get()} onSample={() => choose('sample')} onStart={() => choose('mine')} />;
  if (broken) return <Note title="The app could not start"><Problem error={{ message: broken.message, hint: 'It needs a current browser. Your data was not touched.' }} onRetry={() => location.reload()} /></Note>;
  if (view === 'elsewhere') return <Note title="The app is open in another tab"><p>Only one tab can write your data at a time.</p><Button onClick={() => void open('mine', true)}>Use it here</Button></Note>;
  if (view === 'lost') return <Note title="You continued in another tab"><p>This one stopped, so nothing gets mixed up.</p><Button onClick={() => location.reload()}>Use it here</Button></Note>;
  if (view !== 'open') return <Note title="Opening your sessions..." />;
  return <>
    {problem && <div className="site-problem"><Problem error={{ message: 'Your last changes are not saved.', hint: `${problem.message} Save a backup now, then free some space on this device.` }} /><a className="btn btn-line" {...saveFile('/api/export/backup')}>Save a backup</a></div>}
    {children}
  </>;
}

/** The window that OpenRouter sent back. It closes itself when the app has heard from it. */
function SignedIn({ said, heard }: { said: boolean; heard: Promise<void> }) {
  const [done, setDone] = useState(false);
  useEffect(() => { void heard.then(() => setDone(true)); }, [heard]);
  return done ? <Note title="Connected"><p>You can close this window.</p></Note> : said ? <Note title="Almost done"><p>Go back to the app. It connects by itself.</p></Note> : <Note title="Not connected"><p>OpenRouter did not give its permission. Go back to the app and try again.</p></Note>;
}

const Note = ({ title, children }: { title: string; children?: ReactNode }) => <main className="pair"><Logo size={44} /><h1>{title}</h1>{children}</main>;
