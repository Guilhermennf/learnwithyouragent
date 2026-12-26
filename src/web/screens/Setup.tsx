import { useEffect, useState } from 'react';
import { blockMinutes } from '../../shared/drills.ts';
import { languageName, later, locale, t } from '../../shared/i18n.ts';
import { firstLanguages, languageOf, LANGUAGES } from '../../shared/languages.ts';
import { PURPOSE_INFO } from '../../shared/purposes.ts';
import { LEVELS, PURPOSES, STRUGGLES, type Job, type Pack, type Plan, type Profile } from '../../shared/schema.ts';
import { AgentPicker } from '../components/AgentPicker.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { Join } from '../components/Join.tsx';
import { LanguageChoice } from '../components/LanguageChoice.tsx';
import { SessionTape } from '../components/tape.tsx';
import { Button, Checks, Choice, Field, Logo, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

type PackInfo = Pick<Pack, 'id' | 'title' | 'target' | 'purposes'> & { topics: { id: string; title: string }[] };

/** These go through t() where they are shown. */
const LEVEL_TEXT: Record<Profile['level'], string> = { A1: later('I start from zero'), A2: later('I say short, simple sentences'), B1: later('I get by, with many pauses'), B2: later('I explain most things, not always clearly'), C1: later('I am fluent and want to be precise') };
const STRUGGLE_TEXT: Record<(typeof STRUGGLES)[number], string> = {
  freeze: later('I know it, but I freeze'), mistakes: later('I make many mistakes'), structure: later('My answers get messy'), pronunciation: later('People ask me to repeat'), vocabulary: later('I miss the right word'), listening: later('I get lost when others speak fast'),
};
const beginner = (level: Profile['level']) => level === 'A1' || level === 'A2';

function LanguageSelect({ id, value, onChange }: { id: string; value: string; onChange: (l: Profile['target']) => void }) {
  const names = LANGUAGES.map(l => [l.code, languageName(l.code)]).sort((a, b) => a[1].localeCompare(b[1], locale()));
  return <select id={id} value={value} onChange={e => onChange(languageOf(e.target.value))}>{names.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>;
}

/** One screen of questions, then the AI. Also used later to change the answers. */
export function Setup({ onClose }: { onClose?: () => void }) {
  const { state, refresh, toast } = useApp(), old = state.profile, changing = !!old && !!state.plan;
  const { data: packs } = useData<PackInfo[]>('/packs');
  // Somebody who went to a sign-in page and came back has answered the questions already.
  const [step, setStep] = useState<'you' | 'agent'>(old && !state.plan ? 'agent' : 'you'), [error, setError] = useState<ApiError | null>(null), [own, setOwn] = useState(old?.topics.join('\n') ?? ''), [joining, setJoining] = useState(false), [picked, setPicked] = useState(!!old);
  const { run, job, error: jobError, clear } = useJob<Plan>();
  const [p, setP] = useState<Profile>(() => old ?? { subject: '', packId: '', ...firstLanguages([locale(), ...navigator.languages]), level: 'B1', purposes: [], explain: 'target', struggles: ['freeze'], goal: '', role: '', topics: [], minutes: 20, sessionsPerUnit: 5 });
  const set = (c: Partial<Profile>) => setP(x => ({ ...x, ...c }));
  useEffect(() => { scrollTo(0, 0); }, [step]);
  useEffect(() => {
    if (!packs || !old) return;
    // A profile from an older version names its lessons, not its purposes. And it lists ready-made topics by their id.
    if (!old.purposes.length) set({ purposes: packs.find(k => k.id === old.packId)?.purposes ?? [] });
    setOwn(old.topics.map(id => packs.flatMap(k => k.topics).find(x => x.id === id)?.title ?? id).join('\n'));
  }, [packs]);

  const save = async () => {
    const lessons = (packs ?? await api<PackInfo[]>('/packs')).find(k => k.target.code.slice(0, 2) === p.target.code.slice(0, 2) && k.purposes.some(x => p.purposes.includes(x)));
    await api('/profile', { method: 'PUT', json: { ...p, subject: '', packId: p.level === 'A1' ? '' : lessons?.id ?? '', topics: [...new Set(own.split('\n').map(x => x.trim().slice(0, 120)).filter(Boolean))].slice(0, 20) } });
  };
  const done = async (note: string, to = '/') => { await refresh(); toast(note); onClose?.(); go(to); };
  const build = async (useAgent: boolean) => {
    setError(null); clear();
    try {
      const r = await api<{ plan?: Plan; job?: Job }>('/plan', { json: { useAgent } });
      if (r.plan ?? await run(async () => r.job!)) await done(t('Your plan is ready.'));
    } catch (e) { setError(e as ApiError); }
  };
  /** With an AI at hand the plan starts at once. Without one, connecting it comes first. The demo only acts as if it had one, so it takes the ready-made plan. */
  const ready = state.agent?.state === 'ready' && state.agent.id !== 'manual';
  const next = async () => { setError(null); try { await save(); await refresh(); if (ready) await build(state.on === 'computer'); else setStep('agent'); } catch (e) { setError(e as ApiError); } };
  const instead = async () => { if (job) await api(`/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {}); await build(false); };

  const problem = <><Problem error={error} /><JobPanel job={null} error={jobError} onRetry={() => void build(true)} /></>;
  return (
    <main className="setup">
      <header><Logo /><strong dir="ltr">Learn With<br />Your Agent</strong>{onClose ? <Button small look="line" icon="close" aria-label={t('Close')} onClick={onClose} /> : <LanguageChoice />}</header>
      {job ? <div>
        <h1>{t('Your AI is writing your plan')}</h1>
        <p className="lead">{t('It chooses the topics that fit your goal and puts them in order. This takes up to a minute.')}</p>
        <JobPanel job={job} error={null} />
        <div className="row setup-next"><Button look="line" onClick={() => void instead()}>{t('Do not wait, use a ready-made plan')}</Button></div>
      </div> : step === 'you' ? <div>
        <h1>{t('Which language do you want to speak?')}</h1>
        <div className="card">
          <div className="two">
            <Field label={t('I want to speak')}>{id => <LanguageSelect id={id} value={p.target.code} onChange={target => set({ target })} />}</Field>
            <Field label={t('I already speak')}>{id => <LanguageSelect id={id} value={p.native.code} onChange={native => set({ native })} />}</Field>
          </div>
          <Field label={t('How it goes today')}>{id => <select id={id} value={p.level} onChange={e => { const level = e.target.value as Profile['level']; set({ level, ...(picked ? {} : { explain: beginner(level) ? 'native' : 'target' }) }); }}>{LEVELS.map(l => <option key={l} value={l}>{t(LEVEL_TEXT[l])} ({l})</option>)}</select>}</Field>
        </div>
        <Checks label={t('What do you need it for?')} value={p.purposes} onChange={purposes => set({ purposes })} options={PURPOSES.map(x => ({ value: x, label: t(PURPOSE_INFO[x].name) }))} />
        <Field label={t('In your own words (optional)')} hint={t('Your AI uses this to choose the topics of your plan.')}>{id => <textarea id={id} rows={3} maxLength={600} value={p.goal} placeholder={t('For example: in June I start a new job with a meeting every morning.')} onChange={e => set({ goal: e.target.value })} />}</Field>
        <details className="more">
          <summary>{t('More options')}</summary>
          <div className="card">
            <div className="setting"><span>{t('Minutes a day')}</span><Choice label={t('Minutes a day')} look="bar" value={p.minutes} onChange={minutes => set({ minutes })} options={[10, 20, 30, 45, 60].map(m => ({ value: m, label: String(m) }))} /></div>
            <SessionTape minutes={blockMinutes(p.minutes, false)} />
            <p className="hint">{t('Red is you talking. That is always the longest part.')}</p>
            <div className="setting"><span>{t('Sessions for each topic')}</span><Choice label={t('Sessions for each topic')} look="bar" value={p.sessionsPerUnit <= 4 ? 3 : p.sessionsPerUnit === 5 ? 5 : 7} onChange={sessionsPerUnit => set({ sessionsPerUnit })} options={[3, 5, 7].map(n => ({ value: n, label: String(n) }))} /></div>
          </div>
          <Checks label={t('What gets in your way?')} value={p.struggles} onChange={struggles => set({ struggles })} options={STRUGGLES.map(s => ({ value: s, label: t(STRUGGLE_TEXT[s]) }))} />
          <Choice label={t('Tips and corrections')} value={p.explain} onChange={explain => { setPicked(true); set({ explain }); }} options={[
            { value: 'native', label: t('In {language}', { language: languageName(p.native.code, true) }), hint: t('Easier to understand. What you say and hear is always in the language you learn.') },
            { value: 'target', label: t('In {language}', { language: languageName(p.target.code, true) }), hint: t('More practice, for people who understand it well.') },
          ]} />
          <Field label={t('Topics you want first')} hint={t('One in each line.')}>{id => <textarea id={id} rows={3} value={own} placeholder={t('For example: how our payment system works')} onChange={e => setOwn(e.target.value)} />}</Field>
        </details>
        {problem}
        <div className="row setup-next">
          <Button icon="next" onClick={() => void next()}>{changing ? t('Make a new plan') : t('Create my plan')}</Button>
          {changing && <Button look="line" onClick={() => void save().then(() => done(t('Saved.'), '/settings'), setError)}>{t('Save and keep my plan')}</Button>}
          {!old && <Button look="plain" onClick={() => setJoining(true)}>{t('I already use this on another computer')}</Button>}
        </div>
      </div> : <div>
        <h1>{t('Connect your AI')}</h1>
        <p className="lead">{t('It writes your plan and your lessons, plays the other person and corrects what you say. You use the one you already have, so the app itself costs nothing.')}</p>
        <AgentPicker onConnected={() => void build(true)} />
        {problem}
        <div className="row setup-next">
          <Button look="plain" icon="back" onClick={() => setStep('you')}>{t('Back')}</Button>
          {ready && <Button icon="next" onClick={() => void build(true)}>{t('Create my plan')}</Button>}
          <Button look="line" onClick={() => void build(false)}>{ready ? t('Use a ready-made plan') : t('Continue without an AI')}</Button>
          {!ready && <Button look="plain" onClick={() => void build(true)}>{t('Copy and paste with any chatbot')}</Button>}
        </div>
        {!ready && <p className="hint">{t('Without an AI you get a ready-made plan. You can shadow, record yourself and learn cards, and connect an AI later in Settings.')}</p>}
      </div>}
      {joining && <Join onClose={() => setJoining(false)} />}
    </main>
  );
}
