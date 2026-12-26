// The website: one page about the app, and a demo. The demo is the same app, with an invented learner and nothing saved.
import '../styles/site.css';
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../../shared/i18n.ts';
import { Logo, Problem } from '../components/ui.tsx';
import { go, useRoute } from '../lib/app.tsx';
import { place } from '../lib/place.ts';
import { Welcome } from './Welcome.tsx';

// The address of the first screen of the app and of this page is the same, so the tab remembers which one is open.
const tab = { get: () => { try { return !!sessionStorage.getItem('demo'); } catch { return false; } }, set: (on: boolean) => { try { if (on) sessionStorage.setItem('demo', '1'); else sessionStorage.removeItem('demo'); } catch { /* a private window without storage */ } } };
let starting: Promise<void> | null = null; // the demo starts once, and changing the language keeps it

export function Website({ children }: { children: ReactNode }) {
  const [screen] = useRoute(), [demo, setDemo] = useState(tab.get), [ready, setReady] = useState(false), [broken, setBroken] = useState<Error | null>(null);
  const show = (on: boolean) => { tab.set(on); setDemo(on); };
  useEffect(() => { if (screen === 'try') { show(true); go('/'); } }, [screen]);
  useEffect(() => { if (demo) (starting ??= import('./start.ts').then(m => m.startDemo())).then(() => setReady(true), setBroken); }, [demo]);
  place.leaveDemo = () => { show(false); go('/'); setTimeout(() => document.getElementById('download')?.scrollIntoView(), 60); };

  if (!demo) return <Welcome onDemo={() => { show(true); scrollTo(0, 0); }} />;
  if (broken) return <main className="pair"><Logo size={44} /><Problem error={{ message: t('The demo could not start.'), hint: t('It needs a current browser.') }} onRetry={() => location.reload()} /></main>;
  return ready ? children : <main className="pair"><Logo size={44} /><p className="quiet">{t('One moment...')}</p></main>;
}
