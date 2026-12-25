import { useState } from 'react';
import { AGENT_JOBS, type AgentUse, type Settings as Values } from '../../shared/schema.ts';
import { AgentPicker, type SetupInfo } from '../components/AgentPicker.tsx';
import { PhoneSection, ThisDevice } from '../components/Phone.tsx';
import { VoiceInstall } from '../components/VoiceInstall.tsx';
import { Button, Choice, Field, Icon, PageHead, plural, Problem } from '../components/ui.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';
import { place } from '../lib/place.ts';
import { browserCanTranscribe } from '../lib/recorder.ts';
import { say } from '../lib/say.ts';
import { useTheme } from '../lib/theme.ts';
import { REPOSITORY } from '../../shared/text.ts';
import { Setup } from './Setup.tsx';
import { Remove } from './Topics.tsx';

/** What the agent did, in numbers: which jobs, how fast, and how often the first answer was good. */
function AgentLog() {
  const { data } = useData<AgentUse[]>('/agents/used');
  return !data?.length ? null : (
    <details className="card log">
      <summary>What your agent did</summary>
      {data.map(u => (
        <div className="setting" key={`${u.job}${u.agent}`}>
          <span>{AGENT_JOBS[u.job]}<small>{u.agent}{u.model && ` (${u.model})`}: {plural(u.requests, 'request')}, {u.first === u.requests ? 'all' : u.first} right at the first try{u.good < u.requests && `, ${u.requests - u.good} without an answer`}{u.tokens !== null && `, ${u.tokens.toLocaleString('en-GB')} tokens each`}.</small></span>
          <strong>{u.seconds < 10 ? u.seconds.toFixed(1) : Math.round(u.seconds)} s</strong>
        </div>
      ))}
      <p className="hint">The last 30 days. The app keeps only these numbers, on this device, and never what you said.</p>
    </details>
  );
}

export function Settings() {
  const { state, refresh, toast } = useApp(), s = state.settings, { data: info, reload } = useData<SetupInfo>('/setup'), [error, setError] = useState<ApiError | null>(null), [folder, setFolder] = useState(s.syncDir), [answers, setAnswers] = useState(false), [theme, setTheme] = useTheme();
  const act = async (work: () => Promise<unknown>) => { try { await work(); setError(null); await refresh(); await reload(); } catch (e) { setError(e as ApiError); } };
  const save = (json: Partial<Values>) => act(() => api('/settings', { method: 'PUT', json }));
  const restore = (file: File) => act(async () => { const r = await api<{ changed: number }>('/import/backup', { method: 'POST', body: await file.text(), type: 'application/json' }); toast(`Backup merged, ${plural(r.changed, 'row')} updated.`); });
  if (answers) return <Setup onClose={() => setAnswers(false)} />;
  const local = state.voice.transcribe, you = state.profile!, target = you.target, english = target.code.startsWith('en'), website = state.on === 'website', computer = info?.here === false ? 'your computer' : 'this computer';
  return (
    <div className="settings">
      <PageHead title="Settings" back={['#/', 'Today']} />
      <Problem error={error} />

      <section>
        <div className="group"><button type="button" className="link-row" onClick={() => setAnswers(true)}><span><strong>{you.subject}</strong><br /><small className="quiet">{target.name}, level {you.level}, {you.minutes} minutes a day, {you.sessionsPerUnit} sessions for each topic</small></span><Icon name="chevron" size={18} /></button></div>
      </section>

      <section>
        <h2>Look</h2>
        <div className="card">
          <div className="setting"><span>Appearance</span><Choice label="Appearance" look="bar" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Automatic' }]} /></div>
        </div>
        <p className="hint">Saved on this device only. Automatic follows the device.</p>
      </section>

      <section>
        <h2>Agent</h2>
        <AgentPicker />
        {!website && <p className="hint">The app starts the official program of your agent, with your own login. It never asks for your password or keys, and the agent gets no access to your files.</p>}
        <div className="card"><div className="setting"><label htmlFor="model">Model<small className="sr"> (optional)</small></label><input id="model" placeholder={website ? 'Free models' : "Your agent's default"} defaultValue={s.model} key={s.agent} onBlur={e => { if (e.target.value.trim() !== s.model) void save({ model: e.target.value.trim() }); }} /></div></div>
        <AgentLog />
      </section>

      <section>
        <h2>Lessons</h2>
        <Choice label="Style of the lessons" value={s.look} onChange={look => void save({ look })} options={[
          { value: 'text', label: 'Text', hint: 'Only the words, large and calm.' },
          { value: 'cartoon', label: 'Cartoon', hint: 'A drawn coach points at each line, holds up pictures and listens when it is your turn.' },
          { value: '3d', label: '3D', hint: 'The same coach in 3D, with light and shadow. Uses more battery.' },
        ]} />
        <p className="hint">You can also switch under any lesson, even while it plays. Saved videos get the style you chose.</p>
      </section>

      <section id="voice-section">
        <h2>Voice</h2>
        <div className="card">
          {!website && <div className="setting"><label htmlFor="voice">Voice</label><select id="voice" value={s.voice} disabled={!state.voice.speech || !english} onChange={e => void save({ voice: e.target.value })}>{info?.voices.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></div>}
          <div className="setting"><span>Normal speed</span><Choice label="Normal speed" look="bar" value={s.rate} onChange={rate => void save({ rate })} options={[0.75, 0.9, 1].map(v => ({ value: v, label: `${v}x` }))} /></div>
          {english && <div className="setting"><span>Hear how it sounds</span><Button small look="tint" icon="play" onClick={() => say('Could we check that assumption before we decide?', { lang: target.code, rate: s.rate })}>Try it</Button></div>}
        </div>
        {website ? <p className="hint">Starter lessons come with a recorded natural voice. Everything else is read by the voice of your browser, so it sounds different on every device.</p>
          : state.voice.speech ? <p className="hint">{english ? `The natural voice is installed. It runs on ${computer}.` : `Your browser reads the ${target.name} lessons. The natural voice only speaks English for now.`}</p>
          : info && <VoiceInstall here={info.here} english={english} />}
      </section>

      <section>
        <h2>From speech to text</h2>
        <Choice label="Who writes down what you say" value={s.transcriber} onChange={transcriber => void save({ transcriber })} options={[
          { value: 'auto', label: 'Choose for me', hint: local ? 'Uses the offline transcriber.' : website ? (browserCanTranscribe ? 'Uses this browser.' : 'This browser cannot do it, so you type.') : browserCanTranscribe ? 'Uses this browser, until you install the offline one.' : 'You type, until you install the offline transcriber.' },
          ...(website ? [] : [{ value: 'local' as const, label: `Offline, on ${computer}`, hint: local ? 'Private. Takes a few seconds per recording.' : 'Install it first, under Voice.', disabled: !local }]),
          { value: 'browser', label: 'This browser', hint: browserCanTranscribe ? 'Instant. Most browsers send the audio to their maker for this: Google, Microsoft or Apple.' : 'Not available in this browser.', disabled: !browserCanTranscribe },
          { value: 'type', label: 'I type it myself' },
        ]} />
      </section>

      <section>
        <h2>Cards</h2>
        <div className="card">
          <div className="setting"><label htmlFor="new">New cards a day</label><input id="new" type="number" min={0} max={50} defaultValue={s.newPerDay} onBlur={e => void save({ newPerDay: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))) })} /></div>
          <div className="setting"><label htmlFor="remember">Remember<small>Higher means more reviews every day.</small></label><select id="remember" value={s.retention} onChange={e => void save({ retention: Number(e.target.value) })}>{[0.8, 0.85, 0.9, 0.95].map(v => <option key={v} value={v}>{v * 100}%</option>)}</select></div>
        </div>
      </section>

      <section>
        <h2>Your data</h2>
        <div className="card">
          {info?.here && !website && <Field label="Sync folder" hint="Pick a folder that Google Drive, iCloud, Dropbox or Syncthing already keeps in sync, and choose the same one on your other computers. Recordings stay on this computer.">
            {id => <div className="row"><input id={id} value={folder} placeholder="C:\Users\you\My Drive\Learning" onChange={e => setFolder(e.target.value)} /><Button look="tint" disabled={folder.trim() === s.syncDir} onClick={() => void save({ syncDir: folder.trim() })}>{folder.trim() || !s.syncDir ? 'Use this folder' : 'Stop syncing'}</Button></div>}
          </Field>}
          {s.syncDir && <div className="setting"><span>Synced{info?.lastSync && <small>Last time {new Date(info.lastSync).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>}</span><Button small look="line" icon="loop" onClick={() => void act(async () => { const r = await api<{ error?: string; changed?: number }>('/sync', { method: 'POST' }); if (r.error) throw new ApiError(r.error, 400); toast('Synced.'); })}>Sync now</Button></div>}
          <div className="setting"><span>Backup<small>One file with your plan, cards and talks.</small></span><div className="row"><a className="btn btn-line btn-small" {...saveFile('/api/export/backup')}>Save</a><label className="btn btn-line btn-small file">Restore<input type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ''; }} /></label></div></div>
        </div>
        {website ? <>
          <p className="hint">Everything stays in this browser, on this device. There is no account, so nobody else can read it, and nobody can bring it back. Some browsers clear a website after a week without a visit. Save a backup now and then. The same file opens in the computer version.</p>
          <Remove label="Remove everything from this device" onConfirm={() => place.reset?.()} />
        </> : <p className="hint">Everything lives in one folder on {computer}: <code>{info?.home}</code>. There is no account and no server.</p>}
      </section>

      {website ? <section>
        <h2>On your computer</h2>
        <div className="card">
          <p>The computer version works with your own Claude or ChatGPT plan, through Claude Code or Codex. It adds a natural voice for every text, private transcription, videos you can save, and a search for YouTube clips. It is free too.</p>
          <div className="row"><a className="btn btn-line" href={REPOSITORY} target="_blank" rel="noreferrer">Get it on GitHub</a><a className="btn btn-plain" href="#/welcome">About this website</a></div>
        </div>
      </section> : info && (!info.here ? <ThisDevice /> : <><PhoneSection />

      <section>
        <h2>Let your agent use this app</h2>
        <div className="card">
          <p>Claude Code, Codex and other agents can add cards, lessons and clips here by themselves. Ask one in any project: "add the three sentences I got wrong to my English cards".</p>
          <pre className="code">{info && `claude mcp add --scope user learnwithyouragent -- ${info.mcp}\ncodex mcp add learnwithyouragent -- ${info.mcp}`}</pre>
        </div>
      </section></>)}
    </div>
  );
}
