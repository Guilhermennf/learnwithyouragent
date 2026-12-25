// The first page of the website: what this is, a look at it, and three ways in.
import { blockMinutes } from '../../shared/drills.ts';
import { REPOSITORY } from '../../shared/text.ts';
import { SessionTape } from '../components/tape.tsx';
import { Button, Choice, Logo } from '../components/ui.tsx';
import { useTheme } from '../lib/theme.ts';

const STEPS = [
  ['Recall', 'Answer your cards out loud. Each one returns shortly before you would forget it.'],
  ['Listen', 'Watch a short lesson about your topic. Then speak along with it, one sentence at a time.'],
  ['Speak', 'Explain it, react to it, or play the meeting with your agent. This is always the longest part.'],
  ['Keep', 'Choose the corrections you want to own. They become cards for the next days.'],
];

export function Welcome({ onSample, onStart, again }: { onSample: () => void; onStart: () => void; /** the learner already has data here */ again: boolean }) {
  const [theme, setTheme] = useTheme();
  const begin = <Button look={again ? 'solid' : 'tint'} onClick={onStart}>{again ? 'Open my sessions' : 'Start learning'}</Button>, look = <Button look={again ? 'tint' : 'solid'} icon="play" onClick={onSample}>Try it with sample data</Button>;
  return (
    <div className="site">
      <header className="site-top">
        <span className="brand"><Logo size={32} /><span>Learn With<br />Your Agent</span></span>
        <a className="btn btn-plain btn-small" href={REPOSITORY} target="_blank" rel="noreferrer">GitHub</a>
      </header>
      <main>
        <section className="site-hero">
          <h1>Speak English at work, with the AI agent you already have</h1>
          <p className="lead">Explain something out loud. Your agent corrects your own words, and every correction comes back as a card until it stays with you.</p>
          <div className="row">{again ? <>{begin}{look}</> : <>{look}{begin}</>}</div>
          <p className="hint">Free and open source. No account. Your data stays on your device.</p>
        </section>

        <figure className="site-echo" aria-label="An example of a correction">
          <p className="site-said"><small>You said</small>The payment service was down <mark>since</mark> nine <mark>until</mark> ten.</p>
          <p className="site-better"><small>Say it like this</small>The payment service was down <mark>from</mark> nine <mark>to</mark> ten.</p>
          <figcaption>Use “from … to” for a period that is over. Tomorrow you get this sentence as a card, and you say it from memory.</figcaption>
        </figure>

        <section className="site-video">
          <h2>How it works, in under two minutes</h2>
          <video src="/demo.mp4" poster="/demo.jpg" controls playsInline preload="none"><track kind="captions" src="/demo.vtt" srcLang="en" label="English" /></video>
        </section>

        <section>
          <h2>Thirty minutes, and half of it is you</h2>
          <div className="card"><SessionTape minutes={blockMinutes(30, false)} /></div>
          <ol className="site-steps">{STEPS.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}</ol>
          <p className="site-wide">The starter pack is English for software engineers: stand-ups, incidents, system design, code review and interviews. Your agent writes lessons for any other topic, and for other languages.</p>
        </section>

        <section>
          <h2>Three ways to use it</h2>
          <ul className="site-ways">
            <li className="card"><h3>In this browser</h3><p>On any phone, tablet or computer, with nothing to install. For corrections, connect a free OpenRouter account, or copy and paste with the chatbot you like.</p>{begin}</li>
            <li className="card"><h3>On your computer</h3><p>The full version. It works with your own Claude or ChatGPT plan, through Claude Code or Codex. It adds a natural voice, private transcription and videos you can save.</p><a className="btn btn-tint" href={`${REPOSITORY}#start`} target="_blank" rel="noreferrer">How to install it</a></li>
            <li className="card"><h3>On your phone, from your computer</h3><p>Scan a QR code and your phone opens the app that runs on your computer: the same plan, the same cards, the same agent.</p><a className="btn btn-tint" href={`${REPOSITORY}#on-your-phone`} target="_blank" rel="noreferrer">How it connects</a></li>
          </ul>
        </section>

        <section>
          <h2>Good to know before you start</h2>
          <ul className="group site-facts">
            <li>An AI writes the corrections, and it can be wrong. We test ours and publish the results.</li>
            <li>It does not grade your pronunciation. You compare your recording with a model voice.</li>
            <li>This website cannot use your Claude or ChatGPT plan. That only works through the official programs on your own computer.</li>
            <li>Free models may use what you say for training. Leave out company secrets.</li>
            <li>Browsers can clear the data of a website. The app reminds you to save a backup.</li>
          </ul>
        </section>
      </main>
      <footer>
        <Choice label="Appearance" look="bar" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Automatic' }]} />
        <p>Made by <a href="https://github.com/Guilhermennf" target="_blank" rel="noreferrer">Guilherme Nunes</a>. MIT licence. Not connected to Anthropic, OpenAI or OpenRouter.</p>
      </footer>
    </div>
  );
}
