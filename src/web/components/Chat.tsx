// The chat with the learner's own AI. They say in their own words what they need, the plan changes at once, and one button
// takes it back. On a wide window it stands next to the page, so they see the change happen.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { languageName, t } from '../../shared/i18n.ts';
import type { ChatChange, ChatMessage, Chat as Conversation, Job } from '../../shared/schema.ts';
import { api, type ApiError } from '../lib/api.ts';
import { go, reloadLists, useApp, useData, useJob, useMedia } from '../lib/app.tsx';
import { browserCanTranscribe, useDictation } from '../lib/recorder.ts';
import { JobPanel } from './JobPanel.tsx';
import { Remove } from './Remove.tsx';
import { Button, Icon, Problem, type IconName } from './ui.tsx';

/** Lives as long as the app does, so an answer also arrives while the chat is closed or a session runs. */
export function useChat(screen: string) {
  const { refresh, toast } = useApp(), { run, job, error, clear: forget } = useJob<Conversation>();
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [asked, setAsked] = useState(''), [news, setNews] = useState(false), [failed, setFailed] = useState<ApiError | null>(null);
  const { data, error: broken, reload, set } = useData<Conversation>(open ? '/chat' : null), now = useRef({ open, screen });
  now.current = { open, screen };

  const send = async (message: string) => {
    setAsked(message); setText(''); setFailed(null);
    const r = await run(() => api<Job>('/chat', { json: { text: message } }), () => { setAsked(''); setText(written => written || message); });
    if (!r) return;
    set(r); setAsked('');
    const changes = r.messages.at(-1)?.changes ?? [], plan = changes.some(c => c.what !== 'card');
    if (changes.length) { await refresh(); reloadLists(); }
    if (now.current.open && now.current.screen !== 'session') return;
    setNews(true);
    if (now.current.screen !== 'session') toast(plan ? t('Your AI changed your plan.') : t('Your AI answered in the chat.')); // nobody needs that while they speak
  };
  const act = async (work: () => Promise<Conversation>) => { try { set(await work()); setFailed(null); await refresh(); reloadLists(); } catch (e) { setFailed(e as ApiError); } };
  return {
    open, text, setText, asked, news, job, error, data, problem: broken ?? failed, retry: broken ? reload : undefined, send,
    show: () => { setOpen(true); setNews(false); }, close: () => setOpen(false),
    undo: () => act(() => api<Conversation>('/chat/undo', { method: 'POST' })),
    clear: () => { forget(); setAsked(''); return act(() => api<Conversation>('/chat', { method: 'DELETE' })); },
  };
}
type Chat = ReturnType<typeof useChat>;

/** The way in: a button in the sidebar of a computer, and a round one next to the bar of a phone. */
export const ChatButton = ({ chat, round }: { chat: Chat; round?: boolean }) => (
  <button type="button" className={round ? 'chat-round' : 'chat-open'} data-news={chat.news} aria-haspopup="dialog" aria-expanded={chat.open} aria-label={round ? t('Chat with your AI') : undefined} onClick={chat.open ? chat.close : chat.show}>
    <Icon name="chat" size={round ? 26 : 22} />{!round && <span>{t('Chat with your AI')}</span>}{chat.news && <i><span className="sr">{t('New answer')}</span></i>}
  </button>
);

/** What an answer changed: a picture, what it is, and how it was before. */
function line({ what, from, to }: ChatChange, languages: Record<string, string>): [IconName, string, ReactNode] {
  const step = <><del>{from}</del> <ins>{to}</ins></>;
  switch (what) {
    case 'added': return ['plus', t('New topic'), to];
    case 'removed': return ['close', t('No longer in your plan'), from];
    case 'order': return ['topics', t('New order of your topics'), null];
    case 'card': return ['cards', t('New card'), to];
    case 'focus': return ['check', t('Work on this every day'), to];
    case 'minutes': return ['today', t('Minutes a day'), step];
    case 'sessionsPerUnit': return ['today', t('Sessions for each topic'), step];
    case 'newPerDay': return ['cards', t('New cards a day'), step];
    case 'level': return ['progress', t('Your level'), step];
    case 'explain': return ['settings', t('Tips and corrections'), languages[to!]];
    case 'goal': return ['settings', t('Your goal'), to];
    case 'stuck': return ['settings', t('Where you get stuck'), to];
    case 'role': return ['settings', t('Your work'), to];
  }
}
const ABOUT_PLAN: ChatChange['what'][] = ['added', 'removed', 'order', 'focus'];

export function ChatPanel({ chat, screen }: { chat: Chat; screen: string }) {
  const { state } = useApp(), profile = state.profile!, demo = state.on === 'demo', { data, asked, job, close } = chat, messages = data?.messages ?? [];
  const beside = useMedia('(min-width: 1200px)'), touch = useMedia('(pointer: coarse)'), box = useRef<HTMLDialogElement>(null), log = useRef<HTMLDivElement>(null);
  const languages = { native: t('In {language}', { language: languageName(profile.native.code, true) }), target: t('In {language}', { language: languageName(profile.target.code, true) }) };

  // Before the page is painted, and before the panel leaves it: then the browser puts the focus back where it was.
  useLayoutEffect(() => {
    const d = box.current!, y = scrollY;
    if (beside) d.show(); else d.showModal();
    d.querySelector<HTMLElement>(touch ? 'h2' : 'textarea')!.focus({ preventScroll: true });
    scrollTo(0, y); // the page next to it stays where the person was reading
    return () => d.close();
  }, [beside]);
  // The keyboard of a phone covers the page. The part that is left is where the chat has to fit.
  useEffect(() => {
    const view = visualViewport, d = box.current!;
    if (!view) return;
    const fit = () => { if (view.scale < 1.01) { d.style.setProperty('--top', `${view.offsetTop}px`); d.style.setProperty('--height', `${view.height}px`); } };
    fit(); view.addEventListener('resize', fit); view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, []);
  // The newest question stays in sight, with as much of the answer as there is room for. A problem comes last, so then the end wins.
  useEffect(() => {
    const l = log.current!, question = [...l.querySelectorAll<HTMLElement>('li[data-who="you"]')].at(-1);
    l.scrollTo(0, question && !chat.error && !chat.problem ? question.offsetTop - l.offsetTop - 16 : l.scrollHeight);
  }, [messages.length, asked, job?.status, chat.error, chat.problem]);

  const bubble = (who: ChatMessage['who'], text: string) => <><span className="sr">{who === 'you' ? t('You') : t('Your AI')}: </span><p dir="auto">{text}</p></>;
  const toPlan = () => { if (!beside) close(); go('/'); };
  return (
    <dialog ref={box} className="chat" aria-labelledby="chat-title" onCancel={e => { e.preventDefault(); close(); }} onKeyDown={e => { if (beside && e.key === 'Escape') close(); }} onPointerDown={e => { if (e.target === box.current) close(); }}>
      <header><h2 id="chat-title" tabIndex={-1}>{t('Chat with your AI')}</h2><Button small look="line" icon="close" aria-label={t('Close')} onClick={close} /></header>
      <div className="chat-log" ref={log} role="log" aria-labelledby="chat-title" tabIndex={0}>
        {data && !demo && <div className="chat-note"><p className="hint">{t('Your AI gets what you write here. The app keeps this chat only on your computer.')}</p>{messages.length > 0 && <Remove label={t('Delete this chat')} onConfirm={chat.clear} />}</div>}
        {data && !messages.length && !asked && <Start onPick={text => { chat.setText(text); box.current!.querySelector('textarea')!.focus(); }} />}
        <ol className="turns">
          {messages.map(m => <li key={m.id} data-who={m.who}>
            {bubble(m.who, m.text)}
            {m.changes && <div className="chat-changes" data-undone={!!m.undone}>
              <ul>{m.changes.map((c, i) => { const [icon, name, value] = line(c, languages); return <li key={i}><Icon name={icon} size={18} /><span>{name}{value && <strong dir="auto">{value}</strong>}</span></li>; })}</ul>
              {m.undone ? <p className="hint">{t('You took this back.')}</p> : <div className="row">
                {data!.undo === m.id && <Button small look="line" icon="undo" onClick={() => void chat.undo()}>{t('Undo')}</Button>}
                {(!beside || screen !== '') && m.changes.some(c => ABOUT_PLAN.includes(c.what)) && <Button small look="plain" onClick={toPlan}>{t('See your plan')}</Button>}
              </div>}
            </div>}
          </li>)}
          {asked && <li data-who="you">{bubble('you', asked)}</li>}
        </ol>
        {demo && chat.error ? <Problem error={{ message: chat.error.message, hint: t('In the app, your own AI answers here.') }} /> : <JobPanel job={job} error={chat.error} onRetry={() => void chat.send(asked)} />}
        <Problem error={chat.problem} onRetry={chat.retry && (() => void chat.retry!())} />
      </div>
      <Write chat={chat} touch={touch} />
    </dialog>
  );
}

/** What people can ask for. An example only fills the field, so they can change it before they send it. */
function Start({ onPick }: { onPick: (text: string) => void }) {
  const { state } = useApp(), language = languageName(state.profile!.target.code, true);
  return (
    <div className="chat-start">
      <p>{t('Ask anything, or say what you want to change in your plan.')}</p>
      {[t('I have to give a presentation soon. Help me get ready.'), `${t('I want to talk about something else first:')} `, t('15 minutes a day is enough for me.'), `${t('How do I say this in {language}:', { language })} `].map(x => <Button key={x} small look="tint" onClick={() => onPick(x)}>{x.trim()}</Button>)}
    </div>
  );
}

const agreed = { get: () => { try { return !!localStorage.getItem('dictate'); } catch { return false; } }, set: () => { try { localStorage.setItem('dictate', '1'); } catch { /* a private window without storage: it asks again */ } } };

function Write({ chat, touch }: { chat: Chat; touch: boolean }) {
  const { state } = useApp(), { settings, voice, profile } = state, { text, setText } = chat, busy = !!chat.job, [asking, setAsking] = useState(false);
  const mic = useDictation(profile!.native.code, setText);
  // The keyboard of a phone has its own microphone. Whoever types their talks does not want this one either.
  const speaks = browserCanTranscribe && !touch && settings.transcriber !== 'type';
  // Their sessions are written down on this computer. Here the browser does it, which is something else, so it asks once.
  const news = settings.transcriber === 'local' || (settings.transcriber === 'auto' && voice.transcribe);
  const dictate = () => { if (mic.on) void mic.stop(); else if (news && !agreed.get()) setAsking(true); else mic.start(text); };
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const message = (mic.on ? await mic.stop() : text).trim();
    if (message && !busy) void chat.send(message);
  };
  return (
    <form className="chat-write" onSubmit={e => void submit(e)}>
      {asking && <div className="notice" role="alert">
        <p>{t('Your browser writes down what you say here. Most browsers send the sound to their maker for this: Google, Microsoft or Apple. In your sessions, this computer still does it.')}</p>
        <div className="row"><Button small onClick={() => { agreed.set(); setAsking(false); mic.start(text); }}>{t('Use the microphone')}</Button><Button small look="plain" onClick={() => setAsking(false)}>{t('Not now')}</Button></div>
      </div>}
      {mic.error && <p className="problem" role="alert">{mic.error}</p>}
      <div className="chat-field" data-on={mic.on}>
        <textarea rows={1} maxLength={4000} dir="auto" value={text} aria-label={t('Your message')} placeholder={mic.on ? t('Listening...') : t('Your message')} readOnly={mic.on} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
        {speaks && <Button small look={mic.on ? 'voice' : 'plain'} icon={mic.on ? 'stop' : 'mic'} aria-label={mic.on ? t('Stop') : t('Speak {language}', { language: languageName(profile!.native.code, true) })} aria-pressed={mic.on} onClick={dictate} />}
        <Button type="submit" small icon="send" aria-label={t('Send')} disabled={busy || !text.trim()} />
      </div>
    </form>
  );
}
