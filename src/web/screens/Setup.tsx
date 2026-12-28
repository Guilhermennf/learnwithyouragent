import { useEffect, useId, useState } from 'react';
import { blockMinutes } from '../../shared/drills.ts';
import { languageName, later, locale, t } from '../../shared/i18n.ts';
import { firstLanguages, LANGUAGES } from '../../shared/languages.ts';
import { PURPOSE_INFO } from '../../shared/purposes.ts';
import { LEVELS, PURPOSES, STRUGGLES, type Job, type Pack, type Plan, type Profile } from '../../shared/schema.ts';
import { AgentPicker, type SetupInfo } from '../components/AgentPicker.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { Join } from '../components/Join.tsx';
import { LanguageChoice } from '../components/LanguageChoice.tsx';
import { SessionTape } from '../components/tape.tsx';
import { Button, Checks, Choice, CopyPrompt, Field, Logo, Problem, Sheet } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

type PackInfo = Pick<Pack, 'id' | 'title' | 'target' | 'purposes'> & { topics: { id: string; title: string }[] };

/** These go through t() where they are shown. */
const LEVEL_TEXT: Record<Profile['level'], string> = { A1: later('I start from zero'), A2: later('I say short, simple sentences'), B1: later('I get by, with many pauses'), B2: later('I explain most things, not always clearly'), C1: later('I am fluent and want to be precise') };
const STRUGGLE_TEXT: Record<(typeof STRUGGLES)[number], string> = {
  freeze: later('I know it, but I freeze'), mistakes: later('I make many mistakes'), structure: later('My answers get messy'), pronunciation: later('People ask me to repeat'), vocabulary: later('I miss the right word'), listening: later('I get lost when others speak fast'),
};
const beginner = (level: Profile['level']) => level === 'A1' || level === 'A2';

function LanguageSelect({ id, value, onChange }: { id: string; value: Profile['target']; onChange: (l: Profile['target']) => void }) {
  const all = LANGUAGES.some(l => l.code === value.code) ? LANGUAGES : [...LANGUAGES, value]; // an AI can write down one that is not in our list
  const names = all.map(l => [l.code, languageName(l.code)]).sort((a, b) => a[1].localeCompare(b[1], locale()));
  return <select id={id} value={value.code} onChange={e => onChange(all.find(l => l.code === e.target.value)!)}>{names.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>;
}

/** A question that people answer in their own words. The buttons are a shortcut for everybody who does not like to write. */
function Ask<T extends string>({ question, example, words, onWords, ...quick }: { question: string; example: string; words: string; onWords: (words: string) => void; options: { value: T; label: string }[]; value: T[]; onChange: (value: T[]) => void }) {
  const id = useId();
  return (
    <section>
      <h2 id={id}>{question}</h2>
      <textarea aria-labelledby={id} rows={2} maxLength={600} value={words} placeholder={example} onChange={e => onWords(e.target.value)} />
      <Checks label={t('Or press what fits')} {...quick} />
    </section>
  );
}

/** The same questions, asked by the learner's own AI in a chat. It saves the answers with the command that is in the request. */
function InChat({ onClose }: { onClose: () => void }) {
  const { refresh } = useApp(), { data, error } = useData<{ text: string }>('/setup/request');
  useEffect(() => { const look = setInterval(() => void refresh(), 3000); return () => clearInterval(look); }, [refresh]); // as soon as there is a plan, the app opens
  return (
    <Sheet title={t('Answer in a chat')} onClose={onClose}>
      <p>{t('Copy this prompt and send it to an AI that can work on this computer, for example Claude Code, Codex or Cursor. It asks you the same questions and writes your plan.')}</p>
      <Problem error={error} />
      {data && <CopyPrompt text={data.text} rows={6} />}
      <p className="hint">{t('This page continues by itself when your AI is done. A chatbot in the browser cannot do this, because it does not reach your computer.')} {t('Your AI may ask for your permission a few times. That is normal.')}</p>
    </Sheet>
  );
}

/** One screen of questions, then the AI. Also used later to change the answers. */
export function Setup({ onClose }: { onClose?: () => void }) {
  const { state, refresh, toast } = useApp(), old = state.profile, changing = !!old && !!state.plan;
  const { data: packs } = useData<PackInfo[]>('/packs'), { data: info } = useData<SetupInfo>('/setup'), [icon, setIcon] = useState(true);
  const offer = !changing && info?.here && info.icon === false; // an icon on the desktop, so nobody has to find the start file again
  // Somebody who went to a sign-in page and came back has answered the questions already.
  const [step, setStep] = useState<'you' | 'agent'>(old && !state.plan ? 'agent' : 'you'), [error, setError] = useState<ApiError | null>(null), [own, setOwn] = useState(old?.topics.join('\n') ?? ''), [joining, setJoining] = useState(false), [chatting, setChatting] = useState(false), [picked, setPicked] = useState(!!old);
  const { run, job, error: jobError, clear } = useJob<Plan>();
  const [p, setP] = useState<Profile>(() => old ?? { subject: '', packId: '', ...firstLanguages([locale(), ...navigator.languages]), level: 'B1', purposes: [], explain: 'target', struggles: [], goal: '', stuck: '', role: '', topics: [], minutes: 20, sessionsPerUnit: 5 });
  const set = (c: Partial<Profile>) => setP(x => ({ ...x, ...c }));
  useEffect(() => { scrollTo(0, 0); }, [step]);
  useEffect(() => {
    if (!packs || !old) return;
    // A profile from an older version names its lessons, not its purposes. And it lists ready-made topics by their id.
    if (!old.purposes.length) set({ purposes: packs.find(k => k.id === old.packId)?.purposes ?? [] });
    setOwn(old.topics.map(id => packs.flatMap(k => k.topics).find(x => x.id === id)?.title ?? id).join('\n'));
  }, [packs]);

  const save = () => api('/profile', { method: 'PUT', json: { ...p, subject: '', topics: [...new Set(own.split('\n').map(x => x.trim().slice(0, 120)).filter(Boolean))].slice(0, 20) } });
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
  const next = async () => { setError(null); if (offer && icon) void api('/icon', { method: 'POST' }).catch(() => {}); try { await save(); await refresh(); if (ready) await build(state.on === 'computer'); else setStep('agent'); } catch (e) { setError(e as ApiError); } };
  const instead = async () => { if (job) await api(`/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {}); await build(false); };

  const place = (n: number) => !ready && !changing && <p className="over">{t('Step {n} of {all}', { n, all: 2 })}</p>;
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
        <div className="setup-head">
          {place(1)}
          <h1>{t('Three quick questions')}</h1>
          <p className="lead">{t('Answer the way you talk. Your AI turns it into your plan.')}</p>
          {state.on === 'computer' && !changing && <Button look="plain" onClick={() => setChatting(true)}>{t('I would rather answer in a chat with my AI')}</Button>}
        </div>
        <section>
          <h2>{t('Which language do you want to speak?')}</h2>
          <div className="card">
            <div className="two">
              <Field label={t('I want to speak')}>{id => <LanguageSelect id={id} value={p.target} onChange={target => set({ target })} />}</Field>
              <Field label={t('I already speak')}>{id => <LanguageSelect id={id} value={p.native} onChange={native => set({ native })} />}</Field>
            </div>
            <Field label={t('How it goes today')}>{id => <select id={id} value={p.level} onChange={e => { const level = e.target.value as Profile['level']; set({ level, ...(picked ? {} : { explain: beginner(level) ? 'native' : 'target' }) }); }}>{LEVELS.map(l => <option key={l} value={l}>{t(LEVEL_TEXT[l])} ({l})</option>)}</select>}</Field>
          </div>
        </section>
        <Ask question={t('What do you need it for?')} example={t('For example: in June I start a new job with a meeting every morning.')} words={p.goal} onWords={goal => set({ goal })}
          value={p.purposes} onChange={purposes => set({ purposes })} options={PURPOSES.map(x => ({ value: x, label: t(PURPOSE_INFO[x].name) }))} />
        <Ask question={t('Where do you get stuck?')} example={t('For example: I understand almost everything, but when it is my turn to speak, my head is empty.')} words={p.stuck} onWords={stuck => set({ stuck })}
          value={p.struggles} onChange={struggles => set({ struggles })} options={STRUGGLES.map(s => ({ value: s, label: t(STRUGGLE_TEXT[s]) }))} />
        <details className="more">
          <summary>{t('More options')}</summary>
          <div className="card">
            <div className="setting"><span>{t('Minutes a day')}</span><Choice label={t('Minutes a day')} look="bar" value={p.minutes} onChange={minutes => set({ minutes })} options={[10, 20, 30, 45, 60].map(m => ({ value: m, label: String(m) }))} /></div>
            <SessionTape minutes={blockMinutes(p.minutes, false)} />
            <p className="hint">{t('Red is you talking. That is always the longest part.')}</p>
            <div className="setting"><span>{t('Sessions for each topic')}</span><Choice label={t('Sessions for each topic')} look="bar" value={p.sessionsPerUnit <= 4 ? 3 : p.sessionsPerUnit === 5 ? 5 : 7} onChange={sessionsPerUnit => set({ sessionsPerUnit })} options={[3, 5, 7].map(n => ({ value: n, label: String(n) }))} /></div>
          </div>
          <Choice label={t('Tips and corrections')} value={p.explain} onChange={explain => { setPicked(true); set({ explain }); }} options={[
            { value: 'native', label: t('In {language}', { language: languageName(p.native.code, true) }), hint: t('Easier to understand. What you say and hear is always in the language you learn.') },
            { value: 'target', label: t('In {language}', { language: languageName(p.target.code, true) }), hint: t('More practice, for people who understand it well.') },
          ]} />
          <Field label={t('Topics you want first')} hint={t('One in each line.')}>{id => <textarea id={id} rows={3} value={own} placeholder={t('For example: how our payment system works')} onChange={e => setOwn(e.target.value)} />}</Field>
        </details>
        {offer && <label className="card switch"><input type="checkbox" checked={icon} onChange={() => setIcon(!icon)} /><span>{t('Icon on the desktop')}<small>{t('A double-click on it opens the app.')}</small></span></label>}
        {problem}
        <div className="row setup-next">
          <Button icon="next" onClick={() => void next()}>{changing ? t('Make a new plan') : ready ? t('Create my plan') : t('Continue')}</Button>
          {changing && <Button look="line" onClick={() => void save().then(() => done(t('Saved.'), '/settings'), setError)}>{t('Save and keep my plan')}</Button>}
          {!old && <Button look="plain" onClick={() => setJoining(true)}>{t('I already use this on another computer')}</Button>}
        </div>
      </div> : <div>
        <div className="setup-head">
          {place(2)}
          <h1>{t('Connect your AI')}</h1>
          <p className="lead">{t('It writes your plan and your lessons, plays the other person and corrects what you say. You use the one you already have, so the app itself costs nothing.')}</p>
        </div>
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
      {chatting && <InChat onClose={() => setChatting(false)} />}
    </main>
  );
}
