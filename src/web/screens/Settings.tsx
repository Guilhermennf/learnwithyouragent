import { useEffect, useState } from 'react';
import { date, languageName, later, number, t } from '../../shared/i18n.ts';
import type { AgentJob, AgentUse, Settings as Values } from '../../shared/schema.ts';
import { AgentPicker, type SetupInfo } from '../components/AgentPicker.tsx';
import { LanguageChoice } from '../components/LanguageChoice.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { PhoneSection, ThisDevice } from '../components/Phone.tsx';
import { VoiceInstall } from '../components/VoiceInstall.tsx';
import { Button, Choice, Field, Icon, Problem, Rich } from '../components/ui.tsx';
import { VersionSection } from '../components/Update.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useApp, useData } from '../lib/app.tsx';
import { saveFile } from '../lib/files.ts';
import { browserCanTranscribe } from '../lib/recorder.ts';
import { say } from '../lib/say.ts';
import { useTheme } from '../lib/theme.ts';
import { Setup } from './Setup.tsx';

/** These go through t() where they are shown. */
const JOBS: Record<AgentJob, string> = { plan: later('Learning plan'), lesson: later('Lesson'), cards: later('Cards'), feedback: later('Feedback on a talk'), roleplay: later('Roleplay'), videos: later('Finding videos'), chat: later('Chat') };

/** What the AI did, in numbers: which jobs, how fast, and how often the first answer was good. */
function AgentLog() {
  const { data } = useData<AgentUse[]>('/agents/used');
  const facts = (u: AgentUse) => [
    u.model ? `${u.agent} (${u.model})` : u.agent, t('{count} requests', { count: u.requests }), t('{n} right at the first try', { n: u.first }),
    u.good < u.requests && t('{count} without an answer', { count: u.requests - u.good }), u.tokens !== null && t('{n} tokens each', { n: number(u.tokens) }),
  ].filter(Boolean).join(' · ');
  return !data?.length ? null : (
    <details className="card log">
      <summary>{t('What your AI did')}</summary>
      {data.map(u => <div className="setting" key={`${u.job}${u.agent}`}><span>{t(JOBS[u.job])}<small>{facts(u)}</small></span><strong>{t('{n} s', { n: number(u.seconds, u.seconds < 10 ? 1 : 0) })}</strong></div>)}
      <p className="hint">{t('The last 30 days. The app keeps only these numbers, on this computer, and never what you said.')}</p>
    </details>
  );
}

/** The model is a detail for people who care. The list comes from the service, when it has one. */
function ModelField() {
  const { state, refresh } = useApp(), { agent, model } = state.settings, id = agent === 'auto' ? state.agent?.id : agent, [list, setList] = useState<{ now: string; ids: string[] } | null>(null);
  useEffect(() => { setList(null); if (id && state.agent?.connected) void api<{ now: string; ids: string[] }>(`/connect/${id}/models`).then(setList, () => {}); }, [id, state.agent?.connected]);
  const save = async (to: string) => { if (to !== model) { await api('/settings', { method: 'PUT', json: { model: to } }).catch(() => {}); await refresh(); } };
  return (
    <div className="card"><div className="setting">
      <label htmlFor="model">{t('Model')}<small>{t('Leave it empty for the usual one.')}</small></label>
      <input id="model" dir="ltr" list="models" placeholder={list?.now} defaultValue={model} key={`${id} ${model}`} onBlur={e => void save(e.target.value.trim())} /><datalist id="models">{list?.ids.map(m => <option key={m} value={m} />)}</datalist>
    </div></div>
  );
}

export function Settings() {
  const { state, refresh, toast } = useApp(), s = state.settings, { data: info, reload } = useData<SetupInfo>('/setup'), [error, setError] = useState<ApiError | null>(null), [folder, setFolder] = useState(s.syncDir), [answers, setAnswers] = useState(false), [theme, setTheme] = useTheme();
  const act = async (work: () => Promise<unknown>) => { try { await work(); setError(null); await refresh(); await reload(); } catch (e) { setError(e as ApiError); } };
  const save = (json: Partial<Values>) => act(() => api('/settings', { method: 'PUT', json }));
  const restore = (file: File) => act(async () => { const r = await api<{ changed: number }>('/import/backup', { method: 'POST', body: await file.text(), type: 'application/json' }); toast(t('Backup read, {count} changes.', { count: r.changed })); });
  if (answers) return <Setup onClose={() => setAnswers(false)} />;
  const local = state.voice.transcribe, you = state.profile!, { target } = you, english = target.code.startsWith('en'), demo = state.on === 'demo';
  return (
    <div className="settings">
      <PageHead title={t('Settings')} back={['#/', t('Today')]} />
      <Problem error={error} />

      <section>
        <div className="group"><button type="button" className="link-row" onClick={() => setAnswers(true)}><span><strong>{languageName(target.code)}</strong><small>{[t('Level {level}', { level: you.level }), t('{n} minutes a day', { n: you.minutes }), t('Change your goal and your plan')].join(' · ')}</small></span><Icon name="chevron" size={18} /></button></div>
      </section>

      <section>
        <h2>{t('Look')}</h2>
        <div className="card">
          <div className="setting"><label htmlFor="language">{t('Language of the app')}</label><LanguageChoice id="language" /></div>
          <div className="setting"><span>{t('Appearance')}</span><Choice label={t('Appearance')} look="bar" value={theme} onChange={setTheme} options={[{ value: 'light', label: t('Light') }, { value: 'dark', label: t('Dark') }, { value: 'auto', label: t('Automatic') }]} /></div>
        </div>
      </section>

      {info?.here && info.icon != null && <section>
        <h2>{t('Open the app')}</h2>
        <div className="card"><div className="setting"><span>{t('Icon on the desktop')}<small>{t('A double-click on it opens the app.')}</small></span><Button small look="line" onClick={() => void act(async () => { await api('/icon', { method: 'POST' }); toast(t('The icon is on your desktop.')); })}>{info.icon ? t('Create it again') : t('Create')}</Button></div></div>
      </section>}

      {!demo && <section>
        <h2>{t('Your AI')}</h2>
        <AgentPicker back="settings" />
        <ModelField />
        <AgentLog />
        <p className="hint">{t('With Claude Code or Codex, the app starts the official program with your own login. Your AI only gets what a lesson, a card or a correction needs, and never your files.')}</p>
      </section>}

      <section>
        <h2>{t('Lessons')}</h2>
        <Choice label={t('Style of the lessons')} value={s.look} onChange={look => void save({ look })} options={[
          { value: 'text', label: t('Text'), hint: t('Only the words, large and calm.') },
          { value: 'cartoon', label: t('Cartoon'), hint: t('A drawn coach points at each line, holds up pictures and listens when it is your turn.') },
          { value: '3d', label: t('3D'), hint: t('The same coach in 3D, with light and shadow. Uses more battery.') },
        ]} />
        <p className="hint">{t('You can also switch under any lesson, even while it plays.')}</p>
      </section>

      <section id="voice-section">
        <h2>{t('Voice')}</h2>
        <div className="card">
          {!demo && english && <div className="setting"><label htmlFor="voice">{t('Voice')}</label><select id="voice" value={s.voice} disabled={!state.voice.speech} onChange={e => void save({ voice: e.target.value })}>{info?.voices.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></div>}
          <div className="setting"><span>{t('Normal speed')}</span><Choice label={t('Normal speed')} look="bar" value={s.rate} onChange={rate => void save({ rate })} options={[0.75, 0.9, 1].map(v => ({ value: v, label: `${number(v, v === 0.75 ? 2 : v === 0.9 ? 1 : 0)}x` }))} /></div>
          {english && <div className="setting"><span>{t('Hear how it sounds')}</span><Button small look="tint" icon="play" onClick={() => say('Could we check that assumption before we decide?', { lang: target.code, rate: s.rate })}>{t('Try it')}</Button></div>}
        </div>
        {demo ? null : state.voice.speech ? <p className="hint">{english ? t('The natural voice is installed. It runs on this computer.') : t('Your browser reads the lessons. The natural voice only speaks English for now.')}</p> : info && <VoiceInstall here={info.here} english={english} />}
      </section>

      {!demo && <section>
        <h2>{t('From speech to text')}</h2>
        <Choice label={t('Who writes down what you say')} value={s.transcriber} onChange={transcriber => void save({ transcriber })} options={[
          { value: 'auto', label: t('Choose for me'), hint: local ? t('Uses the transcriber on this computer.') : browserCanTranscribe ? t('Uses this browser, until you install the one for this computer.') : t('You type, until you install the transcriber.') },
          { value: 'local', label: t('On this computer'), hint: local ? t('Private. Takes a few seconds for each recording.') : t('Install it first, under Voice.'), disabled: !local },
          { value: 'browser', label: t('This browser'), hint: browserCanTranscribe ? t('Instant. Most browsers send the sound to their maker for this: Google, Microsoft or Apple.') : t('This browser cannot do it.'), disabled: !browserCanTranscribe },
          { value: 'type', label: t('I type it myself') },
        ]} />
      </section>}

      <section>
        <h2>{t('Cards')}</h2>
        <div className="card">
          <div className="setting"><label htmlFor="new">{t('New cards a day')}</label><input id="new" type="number" min={0} max={50} key={s.newPerDay} defaultValue={s.newPerDay} onBlur={e => void save({ newPerDay: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))) })} /></div>
          <div className="setting"><label htmlFor="remember">{t('How sure you want to be')}<small>{t('Higher means more cards every day.')}</small></label><select id="remember" value={s.retention} onChange={e => void save({ retention: Number(e.target.value) })}>{[0.8, 0.85, 0.9, 0.95].map(v => <option key={v} value={v}>{v * 100}%</option>)}</select></div>
        </div>
      </section>

      {!demo && <section>
        <h2>{t('Your data')}</h2>
        <div className="card">
          <div className="setting"><span>{t('Backup')}<small>{t('One file with your plan, cards and talks.')}</small></span><div className="row"><a className="btn btn-line btn-small" {...saveFile('/api/export/backup')}>{t('Save')}</a><label className="btn btn-line btn-small file">{t('Restore')}<input type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ''; }} /></label></div></div>
        </div>
        <p className="hint"><Rich>{t('Everything is in one folder on this computer: <code>{folder}</code>. There is no account and no server.', { folder: info?.home ?? '' })}</Rich></p>
      </section>}

      {info?.here && !demo && <VersionSection />}

      {!demo && info && (!info.here ? <ThisDevice /> : <details className="more">
        <summary>{t('More: phone, second computer, other programs')}</summary>
        <PhoneSection />
        <section>
          <h2>{t('A second computer')}</h2>
          <div className="card">
            <Field label={t('Sync folder')} hint={t('Pick a folder that Google Drive, iCloud, Dropbox or Syncthing already keeps in sync, and choose the same one on your other computer. Recordings stay on this computer.')}>
              {id => <div className="row"><input id={id} dir="ltr" value={folder} placeholder="C:\Users\you\My Drive\Learning" onChange={e => setFolder(e.target.value)} /><Button look="tint" disabled={folder.trim() === s.syncDir} onClick={() => void save({ syncDir: folder.trim() })}>{folder.trim() || !s.syncDir ? t('Use this folder') : t('Stop syncing')}</Button></div>}
            </Field>
            {s.syncDir && <div className="setting"><span>{t('Synced')}{info.lastSync && <small>{date(info.lastSync, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>}</span><Button small look="line" icon="loop" onClick={() => void act(async () => { const r = await api<{ error?: string }>('/sync', { method: 'POST' }); if (r.error) throw new ApiError(r.error, 400); toast(t('Synced')); })}>{t('Sync now')}</Button></div>}
          </div>
        </section>
        <section>
          <h2>{t('Let your AI use this app')}</h2>
          <div className="card">
            <p>{t('Claude Code, Codex and other programs can add cards, lessons and clips here by themselves. Ask in any project: “Add the three sentences I got wrong to my cards”. Type one of these lines in a terminal once:')}</p>
            <pre className="code" dir="ltr">{`claude mcp add --scope user learnwithyouragent -- ${info.mcp}\ncodex mcp add learnwithyouragent -- ${info.mcp}`}</pre>
          </div>
        </section>
      </details>)}
    </div>
  );
}
