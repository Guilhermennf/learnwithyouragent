import { useState } from 'react';
import type { Settings as Values } from '../../shared/schema.ts';
import { AgentPicker, type SetupInfo } from '../components/AgentPicker.tsx';
import { Button, Choice, Field, plural, Problem } from '../components/ui.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { browserCanTranscribe } from '../lib/recorder.ts';
import { say } from '../lib/say.ts';
import { Setup } from './Setup.tsx';

export function Settings() {
  const { state, refresh, toast } = useApp(), s = state.settings, { data: info, reload } = useData<SetupInfo>('/setup'), [error, setError] = useState<ApiError | null>(null), [folder, setFolder] = useState(s.syncDir), [answers, setAnswers] = useState(false);
  const act = async (work: () => Promise<unknown>) => { try { await work(); setError(null); await refresh(); await reload(); } catch (e) { setError(e as ApiError); } };
  const save = (json: Partial<Values>) => act(() => api('/settings', { method: 'PUT', json }));
  const restore = (file: File) => act(async () => { const r = await api<{ changed: number }>('/import/backup', { method: 'POST', body: await file.text(), type: 'application/json' }); toast(`Backup merged, ${plural(r.changed, 'row')} updated.`); });
  if (answers) return <Setup onClose={() => setAnswers(false)} />;
  const local = state.voice.transcribe, target = state.profile!.target, english = target.code.startsWith('en');
  return (
    <div className="settings">
      <header className="page-head"><div><h1>Settings</h1></div></header>
      <Problem error={error} />

      <section><h2>You</h2><p>{state.profile!.subject}, {state.profile!.target.name} at level {state.profile!.level}, {state.profile!.minutes} minutes a day, {state.profile!.sessionsPerUnit} sessions for each topic.</p><Button look="line" onClick={() => setAnswers(true)}>Change my answers</Button></section>

      <section>
        <h2>Agent</h2>
        <p>The app starts the official program of your agent, with your own login. It never asks for your password or keys, and the agent gets no access to your files.</p>
        <AgentPicker />
        <Field label="Model (optional)" hint="Leave empty to use your agent's default.">{id => <input id={id} defaultValue={s.model} key={s.agent} onBlur={e => { if (e.target.value.trim() !== s.model) void save({ model: e.target.value.trim() }); }} />}</Field>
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

      <section>
        <h2>Voice</h2>
        {!english ? <p>Your browser reads the {target.name} lessons. The natural voice only speaks English for now, but <code>npm run voice</code> still gives you offline transcription.</p>
          : state.voice.speech ? <p>Natural voice installed. It runs on this computer.</p> : <p>Lessons in the pack come with a natural voice. For everything else your browser's voice is used. For a natural voice everywhere, run <code>npm run voice</code> once. It downloads about 600 MB.</p>}
        <div className="two">
          <Field label="Voice">{id => <select id={id} value={s.voice} disabled={!state.voice.speech || !english} onChange={e => void save({ voice: e.target.value })}>{info?.voices.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select>}</Field>
          <div className="field"><span className="label">Normal speed</span><Choice label="Normal speed" look="bar" value={s.rate} onChange={rate => void save({ rate })} options={[0.75, 0.9, 1].map(v => ({ value: v, label: `${v}x` }))} /></div>
        </div>
        {english && <Button look="line" icon="play" onClick={() => say("Could we check that assumption before we decide?", { lang: target.code, rate: s.rate })}>Try it</Button>}
      </section>

      <section>
        <h2>From speech to text</h2>
        <Choice label="Who writes down what you say" value={s.transcriber} onChange={transcriber => void save({ transcriber })} options={[
          { value: 'auto', label: 'Choose for me', hint: local ? 'Uses the offline transcriber.' : browserCanTranscribe ? 'Uses this browser. Offline as soon as you install it.' : 'You type, until you install the offline transcriber.' },
          { value: 'local', label: 'Offline, on this computer', hint: local ? 'Private. Takes a few seconds per recording.' : 'Run "npm run voice" first.', disabled: !local },
          { value: 'browser', label: 'This browser', hint: browserCanTranscribe ? 'Instant. Chrome and Edge send the audio to Google or Microsoft for this.' : 'Not available in this browser.', disabled: !browserCanTranscribe },
          { value: 'type', label: 'I type it myself' },
        ]} />
      </section>

      <section>
        <h2>Cards</h2>
        <div className="two">
          <Field label="New cards a day">{id => <input id={id} type="number" min={0} max={50} defaultValue={s.newPerDay} onBlur={e => void save({ newPerDay: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))) })} />}</Field>
          <Field label="Remember" hint="Higher means more reviews every day.">{id => <select id={id} value={s.retention} onChange={e => void save({ retention: Number(e.target.value) })}>{[0.8, 0.85, 0.9, 0.95].map(v => <option key={v} value={v}>{v * 100}%</option>)}</select>}</Field>
        </div>
      </section>

      <section>
        <h2>Your data</h2>
        <p>Everything lives in one folder on this computer: <code>{info?.home}</code>. There is no account and no server.</p>
        <Field label="Sync folder" hint="Pick a folder that Google Drive, iCloud, Dropbox or Syncthing already keeps in sync, and choose the same one on your other computers. Recordings stay on this computer.">
          {id => <div className="row"><input id={id} value={folder} placeholder="C:\Users\you\My Drive\Learning" onChange={e => setFolder(e.target.value)} /><Button look="line" disabled={folder.trim() === s.syncDir} onClick={() => void save({ syncDir: folder.trim() })}>{folder.trim() || !s.syncDir ? 'Use this folder' : 'Stop syncing'}</Button></div>}
        </Field>
        {s.syncDir && <div className="row"><Button look="line" icon="loop" onClick={() => void act(async () => { const r = await api<{ error?: string; changed?: number }>('/sync', { method: 'POST' }); if (r.error) throw new ApiError(r.error, 400); toast('Synced.'); })}>Sync now</Button>{info?.lastSync && <span className="hint">Last sync {new Date(info.lastSync).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}</div>}
        <div className="row"><a className="btn btn-line" href="/api/export/backup" download>Save a backup</a><label className="btn btn-plain file">Restore a backup<input type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ''; }} /></label></div>
      </section>

      <section>
        <h2>Phone</h2>
        <p>Start the app with <code>npm start -- --lan</code> and open the address from the terminal on your phone, on the same Wi-Fi. Cards and lessons work right away. Phones only open the microphone over HTTPS, and the README shows how with Tailscale.</p>
      </section>

      <section>
        <h2>Let your agent use this app</h2>
        <p>Claude Code, Codex and other agents can add cards, lessons and clips here by themselves. Ask one in any project: "add the three sentences I got wrong to my English cards".</p>
        <pre className="code">{info && `claude mcp add --scope user learnwithyouragent -- ${info.mcp}\ncodex mcp add learnwithyouragent -- ${info.mcp}`}</pre>
      </section>
    </div>
  );
}
