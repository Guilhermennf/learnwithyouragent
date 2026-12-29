import '@fontsource-variable/inter/opsz.css';
import './styles/base.css';
import './styles/app.css';
import './styles/stage.css';
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { later, locale, t } from '../shared/i18n.ts';
import type { Look } from '../shared/schema.ts';
import { ChatButton, ChatPanel, useChat } from './components/Chat.tsx';
import { Pair } from './components/Phone.tsx';
import { Button, Empty, Icon, Logo, Notice, Problem, Rich, type IconName } from './components/ui.tsx';
import { UsageMeter } from './components/Usage.tsx';
import type { ApiError } from './lib/api.ts';
import { AppProvider, go, useApp, useRoute } from './lib/app.tsx';
import { onLanguage, speak } from './lib/language.ts';
import { place } from './lib/place.ts';
import { setVoiceKey } from './lib/say.ts';
import { useFreshUsage } from './lib/usage.ts';
import { Cards, ReviewScreen } from './screens/Cards.tsx';
import { Progress } from './screens/Progress.tsx';
import { RenderScreen } from './screens/RenderScreen.tsx';
import { SessionScreen } from './screens/SessionScreen.tsx';
import { Settings } from './screens/Settings.tsx';
import { Setup } from './screens/Setup.tsx';
import { ClipPage, ShadowScreen } from './screens/ShadowScreen.tsx';
import { Today } from './screens/Today.tsx';
import { TopicPage, Topics } from './screens/Topics.tsx';

/** These go through t() where they are shown. */
const NAV: [string, string, IconName][] = [['', later('Today'), 'today'], ['topics', later('Topics'), 'topics'], ['shadow', later('Shadowing'), 'shadow'], ['cards', later('Cards'), 'cards'], ['progress', later('Progress'), 'progress'], ['settings', later('Settings'), 'settings']];
const OTHERS: Record<string, string> = { session: later('Session'), review: later('Review') };

function Shell() {
  const { state } = useApp(), [screen = '', id] = useRoute(), chat = useChat(screen);
  setVoiceKey(`${state.settings.voice}-${state.voice.speech}`);
  useFreshUsage([state.agent?.id, state.agent?.state, state.settings.model].join(' '));
  useEffect(() => { const name = NAV.find(n => n[0] === screen)?.[1] ?? OTHERS[screen]; document.title = name ? `${t(name)} · Learn With Your Agent` : 'Learn With Your Agent'; }, [screen]);
  useEffect(() => { if (screen === 'join') location.replace('#/'); }, [screen]); // a phone that is connected already scanned a new code
  if (!state.profile || !state.plan) return <Setup />;
  if (screen === 'session') return <SessionScreen />;
  const due = state.due + state.fresh, current = screen === 'review' ? 'cards' : screen;
  return (
    <div className="shell" data-chat={chat.open}>
      <nav className="rail" aria-label={t('Main')}>
        <a className="brand" href="#/"><Logo size={32} /><span dir="ltr">Learn With<br />Your Agent</span></a>
        <ul>{NAV.map(([path, label, icon]) => <li key={path}><a href={`#/${path}`} aria-current={current === path ? 'page' : undefined}><Icon name={icon} size={22} /><span>{t(label)}</span>{path === 'cards' && due > 0 && <b className="mono" aria-label={t('{n} due', { n: due })}>{due}</b>}</a></li>)}</ul>
        <ChatButton chat={chat} />
        <UsageMeter />
      </nav>
      <ChatButton chat={chat} round />
      <main className="page">
        {state.on === 'demo' && <Notice short action={<Button small onClick={() => place.leaveDemo?.()}>{t('Get the app')}</Button>}><Rich>{t('<b>This is a demo</b> with an invented learner. Nothing you do here is saved.')}</Rich></Notice>}
        {screen === '' ? <Today onChat={chat.show} /> : screen === 'review' ? <ReviewScreen /> : screen === 'cards' ? <Cards /> : screen === 'topics' ? (id ? <TopicPage key={id} id={id} /> : <Topics />)
          : screen === 'shadow' ? (id ? <ClipPage key={id} id={id} /> : <ShadowScreen />) : screen === 'progress' ? <Progress /> : screen === 'settings' ? <Settings />
          : <Empty title={t('There is nothing here.')}><Button onClick={() => go('/')}>{t('Back to today')}</Button></Empty>}
      </main>
      {chat.open && <ChatPanel chat={chat} screen={screen} />}
    </div>
  );
}

const Loading = (error: ApiError | null) => <main className="pair"><Logo size={44} />{error ? <Problem error={error} onRetry={() => location.reload()} /> : <p className="quiet">{t('One moment...')}</p>}</main>;

/** The website: one page, and a demo of the app without a server. This part is only in the files that `npm run site` makes. */
const Website = import.meta.env.MODE === 'site' ? lazy(() => import('./local/Website.tsx').then(m => ({ default: m.Website }))) : null;

const rendering = !Website && location.hash.match(/^#\/render\/([^/]+)(?:\/(text|cartoon|3d))?/);
const root = createRoot(document.getElementById('root')!);
/** Another language is another key, so every text is written again. What the person typed on the open screen stays behind. */
const paint = () => {
  const app = <AppProvider key={locale()} pair={<Pair />} loading={Loading}><Shell /></AppProvider>;
  root.render(rendering ? <RenderScreen topicId={decodeURIComponent(rendering[1])} look={(rendering[2] ?? 'text') as Look} /> : <StrictMode>{Website ? <Suspense><Website key={locale()}>{app}</Website></Suspense> : app}</StrictMode>);
};
onLanguage(paint);
void speak().then(paint);
