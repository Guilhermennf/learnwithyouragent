import '@fontsource-variable/inter/opsz.css';
import './styles/base.css';
import './styles/app.css';
import './styles/stage.css';
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Look } from '../shared/schema.ts';
import { Button, Empty, Icon, Logo, Notice, Problem, type IconName } from './components/ui.tsx';
import { api, type ApiError } from './lib/api.ts';
import { AppProvider, go, useApp, useRoute } from './lib/app.tsx';
import { place } from './lib/place.ts';
import { setVoiceKey } from './lib/say.ts';
import { Cards, ReviewScreen } from './screens/Cards.tsx';
import { Progress } from './screens/Progress.tsx';
import { RenderScreen } from './screens/RenderScreen.tsx';
import { SessionScreen } from './screens/SessionScreen.tsx';
import { Settings } from './screens/Settings.tsx';
import { Setup } from './screens/Setup.tsx';
import { ClipPage, ShadowScreen } from './screens/ShadowScreen.tsx';
import { Today } from './screens/Today.tsx';
import { TopicPage, Topics } from './screens/Topics.tsx';

const NAV: [string, string, IconName][] = [['', 'Today', 'today'], ['topics', 'Topics', 'topics'], ['shadow', 'Shadow', 'shadow'], ['cards', 'Cards', 'cards'], ['progress', 'Progress', 'progress'], ['settings', 'Settings', 'settings']];

function Shell() {
  const { state } = useApp(), [screen = '', id] = useRoute();
  setVoiceKey(`${state.settings.voice}-${state.voice.speech}`);
  useEffect(() => { const name = NAV.find(n => n[0] === screen)?.[1] ?? { session: 'Session', review: 'Review' }[screen]; document.title = name ? `${name} · Learn With Your Agent` : 'Learn With Your Agent'; }, [screen]);
  if (!state.profile || !state.plan) return <Setup />;
  if (screen === 'session') return <SessionScreen />;
  const due = state.due + state.fresh, current = screen === 'review' ? 'cards' : screen;
  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <a className="brand" href="#/"><Logo size={32} /><span>Learn With<br />Your Agent</span></a>
        <ul>{NAV.map(([path, label, icon]) => <li key={path}><a href={`#/${path}`} aria-current={current === path ? 'page' : undefined}><Icon name={icon} size={22} /><span>{label}</span>{path === 'cards' && due > 0 && <b className="mono" aria-label={`${due} due`}>{due}</b>}</a></li>)}</ul>
      </nav>
      <main className="page">
        {state.sample && <Notice short action={<Button small onClick={() => place.startOwn?.()}>Start with my own</Button>}><strong>Sample data.</strong> Nothing you do here is saved.</Notice>}
        {screen === '' ? <Today /> : screen === 'review' ? <ReviewScreen /> : screen === 'cards' ? <Cards /> : screen === 'topics' ? (id ? <TopicPage key={id} id={id} /> : <Topics />)
          : screen === 'shadow' ? (id ? <ClipPage key={id} id={id} /> : <ShadowScreen />) : screen === 'progress' ? <Progress /> : screen === 'settings' ? <Settings />
          : <Empty title="There is nothing here."><Button onClick={() => go('/')}>Back to today</Button></Empty>}
      </main>
    </div>
  );
}

function Pair() {
  const [code, setCode] = useState(''), [error, setError] = useState<ApiError | null>(null);
  const send = async () => { try { await api('/pair', { json: { code } }); location.reload(); } catch (e) { setError(e as ApiError); } };
  return (
    <main className="pair">
      <Logo size={44} /><h1>Connect this phone</h1><p>Type the code shown in the terminal where the app is running.</p>
      <form onSubmit={e => { e.preventDefault(); void send(); }}><input aria-label="Code" className="mono" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} autoFocus onChange={e => setCode(e.target.value)} /><Button type="submit" disabled={code.replace(/\D/g, '').length !== 6}>Connect</Button></form>
      <Problem error={error} />
    </main>
  );
}

const Loading = (error: ApiError | null) => <main className="pair"><Logo size={44} />{error ? <Problem error={error} onRetry={() => location.reload()} /> : <p className="quiet">Opening your sessions...</p>}</main>;

const app = <AppProvider pair={<Pair />} loading={Loading}><Shell /></AppProvider>;

/** The website is the same app without a server. This part is only in the files that `npm run site` makes. */
const Website = import.meta.env.MODE === 'site' ? lazy(() => import('./local/Website.tsx').then(m => ({ default: m.Website }))) : null;

const rendering = !Website && location.hash.match(/^#\/render\/([^/]+)(?:\/(text|cartoon|3d))?/);
createRoot(document.getElementById('root')!).render(
  rendering ? <RenderScreen topicId={decodeURIComponent(rendering[1])} look={(rendering[2] ?? 'text') as Look} /> : <StrictMode>{Website ? <Suspense><Website>{app}</Website></Suspense> : app}</StrictMode>,
);
