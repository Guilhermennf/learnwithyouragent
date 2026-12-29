// The website itself: what the app is, how it works, how to get it. For somebody who never opened a terminal, and for a developer.
import { useEffect, useState, type MouseEvent } from 'react';
import { locale, t } from '../../shared/i18n.ts';
import { installRequest } from '../../shared/request.ts';
import { DOWNLOAD, REPOSITORY, SITE } from '../../shared/text.ts';
import { LanguageChoice } from '../components/LanguageChoice.tsx';
import { Button, Choice, CopyPrompt, copyText, Icon, Logo, Notice, Rich } from '../components/ui.tsx';
import { useTheme } from '../lib/theme.ts';
import { hasOldData, removeOldData, saveOldData } from './old-data.ts';

/** The languages the film speaks. Everybody else sees the English one. `npm run demo` makes them. */
export const FILMS = ['en', 'pt'];
const SYSTEMS = [{ id: 'windows', name: 'Windows' }, { id: 'mac', name: 'Mac' }, { id: 'linux', name: 'Linux' }] as const;
/** null on a phone or a tablet, where the app cannot run. An iPad says that it is a Mac, but no Mac has a touch screen. */
const system = /Android|iPhone|iPad|CrOS/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? null
  : /Windows/.test(navigator.userAgent) ? SYSTEMS[0] : /Mac/.test(navigator.userAgent) ? SYSTEMS[1] : SYSTEMS[2];
const CLONE = `git clone ${REPOSITORY}.git\ncd learnwithyouragent\nnpm start`;

const Out = ({ href, look = 'line', children }: { href: string; look?: string; children: string }) => <a className={`btn btn-${look}`} href={href} target="_blank" rel="noreferrer">{children}</a>;
const Download = ({ look = 'solid' }: { look?: string }) => system && <a className={`btn btn-${look}`} href={`${DOWNLOAD}-${system.id}.zip`}><Icon name="download" /><span>{t('Download for {system}', { system: system.name })}</span></a>;

export function Welcome({ onDemo }: { onDemo: () => void }) {
  const [theme, setTheme] = useTheme(), [copied, setCopied] = useState(false), film = FILMS.includes(locale()) ? locale() : 'en';
  const share = () => navigator.share ? void navigator.share({ title: 'Learn With Your Agent', url: SITE }).catch(() => {}) : void navigator.clipboard.writeText(SITE).then(() => setCopied(true));
  const steps = [
    [t('Say what you need'), t('Which language, and what for: your job, an interview, a trip. Your AI makes a plan for you, and changes it when you ask in the chat.')],
    [t('Watch and repeat'), t('A short lesson about one topic. You listen, then you say it together with the voice.')],
    [t('Now you speak'), t('You explain it in your own words. Your AI corrects what you said.')],
    [t('Remember it'), t('Each correction becomes a card. It comes back shortly before you would forget it.')],
  ];
  return (
    <div className="site">
      <header className="site-top">
        <span className="brand"><Logo size={32} /><span dir="ltr">Learn With<br />Your Agent</span></span>
        <span className="row"><LanguageChoice /><a className="btn btn-plain btn-small" href={REPOSITORY} target="_blank" rel="noreferrer">GitHub</a></span>
      </header>
      <main>
        <section className="site-hero">
          <h1>{t('Learn a language by speaking it')}</h1>
          <p className="lead">{t('You speak, and the AI you already use corrects your own words. It is free and runs on your computer.')}</p>
          <div className="site-start">
            {system ? <div><Download /><p className="hint">{t('Unpack it, open the file “start” and answer three questions.')}</p></div>
              : <div><Button icon="play" onClick={onDemo}>{t('See a demo')}</Button><Button look="tint" onClick={share}>{copied ? t('Link copied') : t('Send the link to my computer')}</Button></div>}
            <InstallPrompt />
            {system && <div><Button look="plain" icon="play" onClick={onDemo}>{t('See a demo')}</Button></div>}
          </div>
          <p className="hint">{system ? t('No account. No ads. Your plan, your cards and your recordings are saved only on your computer.') : t('The app runs on a computer with Windows, macOS or Linux.')}</p>
        </section>

        <figure className="site-echo" aria-label={t('An example of a correction')}>
          <p className="site-said"><small>{t('You said')}</small><span lang="en" dir="ltr">The payment service was down <mark>since</mark> nine <mark>until</mark> ten.</span></p>
          <p className="site-better"><small>{t('Say it like this')}</small><span lang="en" dir="ltr">The payment service was down <mark>from</mark> nine <mark>to</mark> ten.</span></p>
          <figcaption>{t('Your AI also says why. Tomorrow this sentence comes back as a card, and you say it from memory.')}</figcaption>
        </figure>

        {hasOldData() && <OldData />}

        <section className="site-video">
          <h2>{t('See how it works')}</h2>
          <video src={`/demo.${film}.mp4`} poster={`/demo.${film}.jpg`} controls playsInline preload="metadata" />
          <ol className="site-steps">{steps.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}</ol>
        </section>

        <section id="download">
          <h2>{t('Start in a minute')}</h2>
          <ol className="site-get">
            <li className="card">
              <h3>{t('Download it and unpack the file')}</h3>
              {system ? <Download /> : <p>{t('Open this page on your computer.')}</p>}
              <p className="hint">{SYSTEMS.map((s, i) => <span key={s.id}>{i > 0 && ' · '}<a href={`${DOWNLOAD}-${s.id}.zip`}>{s.name}</a></span>)} · <a href={`${DOWNLOAD}-mac-intel.zip`}>Mac (Intel)</a></p>
            </li>
            <li className="card"><h3><Rich>{t('Open the file <code>start</code>')}</Rich></h3><p>{t('The app opens in your browser. There is nothing else to install. Next time, use the icon on your desktop.')}</p></li>
            <li className="card"><h3>{t('Answer three questions and connect your AI')}</h3><p>{t('Claude, ChatGPT, Gemini, Grok, DeepSeek, OpenRouter, or a model on your own computer. If you have none, OpenRouter has free ones.')}</p></li>
          </ol>
          <details><summary>{t('Your computer shows a warning?')}</summary><p>{t('That is normal for small free apps: a certificate for the file costs money every year. On Windows, press “More info” and then “Run anyway”. On a Mac, open System Settings, then “Privacy & Security”, and press “Open Anyway”. The code is public, so anybody can check what the app does.')}</p></details>
        </section>

        <section id="ai">
          <h2>{t('Or let your AI do it')}</h2>
          <p className="lead">{t('Copy this prompt and paste it into your AI. It installs the app, asks you a few questions in a chat and writes your plan. You answer in your own words.')}</p>
          <div className="card site-request"><CopyPrompt text={installRequest()} rows={12} /></div>
          <p className="hint">{t('This needs an AI that can work on your computer, for example Claude Code, Codex or Cursor, also inside the Claude and ChatGPT apps. A chatbot in the browser cannot install anything.')} {t('Your AI may ask for your permission a few times. That is normal.')}</p>
        </section>

        <section>
          <h2>{t('For developers')}</h2>
          <p className="lead">{t('The code is open, under the MIT licence. Read it, change it, use it, or send an improvement. It needs Node.js 24.')}</p>
          <pre className="code" dir="ltr">{CLONE}</pre>
          <div className="row"><Out href={REPOSITORY} look="tint">{t('Code on GitHub')}</Out><Out href={`${REPOSITORY}/blob/main/docs/architecture.md`}>{t('How it is built')}</Out><Out href={`${REPOSITORY}/blob/main/CONTRIBUTING.md`}>{t('How to help')}</Out></div>
        </section>

        <section>
          <h2>{t('Good to know')}</h2>
          <ul className="group site-facts">
            <li>{t('The ready-made lessons teach English to people who work with software. For any other goal or language, your AI writes the lessons.')}</li>
            <li>{t('An AI writes the corrections, and it can be wrong. The results of our tests are public.')}</li>
            <li>{t('It does not grade your pronunciation. You compare your recording with the voice of the lesson.')}</li>
            <li>{t('The app costs nothing. Your AI can have its own price or daily limit.')}</li>
          </ul>
        </section>
      </main>
      <footer>
        <p className="site-why">{t('I made this for myself, because I wanted to speak better English at work. I hope it helps you with your language too.')} <a href="https://github.com/Guilhermennf" target="_blank" rel="noreferrer">Guilherme Nunes</a></p>
        <Choice label={t('Appearance')} look="bar" value={theme} onChange={setTheme} options={[{ value: 'light', label: t('Light') }, { value: 'dark', label: t('Dark') }, { value: 'auto', label: t('Automatic') }]} />
        <p>{t('MIT licence. Not connected to Anthropic, OpenAI or any other AI company.')}</p>
      </footer>
    </div>
  );
}

/** The whole installation in one click, for somebody whose AI can work on the computer. The box further down shows the same text. */
function InstallPrompt() {
  const [copied, setCopied] = useState(false), [width, setWidth] = useState<number>(); // the short "Copied" must not move what stands next to it
  useEffect(() => { if (!copied) return; const back = setTimeout(() => setCopied(false), 15_000); return () => clearTimeout(back); }, [copied]);
  const copy = async (e: MouseEvent<HTMLButtonElement>) => {
    setWidth(e.currentTarget.offsetWidth);
    const box = document.querySelector<HTMLTextAreaElement>('#ai textarea'), done = await copyText(installRequest(), box);
    if (!done) box?.scrollIntoView({ block: 'center' });
    setCopied(done);
  };
  return (
    <div>
      <Button look="tint" icon={copied ? 'check' : 'copy'} style={{ minWidth: copied ? width : undefined }} onClick={copy}>{copied ? t('Copied') : t('Copy install prompt')}</Button>
      <p className="hint" role="status">{copied ? t('Now paste it into Claude Code or Codex on your computer and send it.') : t('For Claude Code or Codex: your AI installs the app and sets it up with you.')}</p>
    </div>
  );
}

function OldData() {
  const [step, setStep] = useState<'found' | 'saved' | 'gone'>('found'), [failed, setFailed] = useState(false);
  if (step === 'gone') return null;
  return <Notice action={step === 'found' ? <Button small onClick={() => void saveOldData().then(() => setStep('saved'), () => setFailed(true))}>{t('Save my data')}</Button> : <Button small look="line" onClick={() => { removeOldData(); setStep('gone'); }}>{t('Remove it from this browser')}</Button>}>
    {failed ? t('Your data could not be read.') : step === 'found' ? t('You used the app on this website before. It now runs on your computer. Save your data as a file, and open that file in the app.') : t('Saved. In the app, open Settings and press “Restore”.')}
  </Notice>;
}
