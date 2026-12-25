import { useEffect, useState } from 'react';
import { blockMinutes } from '../../shared/drills.ts';
import { LEVELS, STRUGGLES, type Job, type Plan, type Profile } from '../../shared/schema.ts';
import { AgentPicker } from '../components/AgentPicker.tsx';
import { JobPanel } from '../components/JobPanel.tsx';
import { Join } from '../components/Join.tsx';
import { SessionTape } from '../components/tape.tsx';
import { Button, Checks, Choice, Field, Logo, plural, Problem } from '../components/ui.tsx';
import { api, type ApiError } from '../lib/api.ts';
import { go, useApp, useData, useJob } from '../lib/app.tsx';

export type PackInfo = { id: string; title: string; description: string; target: { code: string; name: string }; topics: { id: string; title: string; group: string }[] };

export const LANGUAGES = [
  ['en-US', 'English'], ['pt-BR', 'Portuguese'], ['es-ES', 'Spanish'], ['fr-FR', 'French'], ['de-DE', 'German'], ['it-IT', 'Italian'], ['nl-NL', 'Dutch'], ['pl-PL', 'Polish'],
  ['uk-UA', 'Ukrainian'], ['ru-RU', 'Russian'], ['tr-TR', 'Turkish'], ['ar-SA', 'Arabic'], ['hi-IN', 'Hindi'], ['id-ID', 'Indonesian'], ['vi-VN', 'Vietnamese'], ['ja-JP', 'Japanese'], ['ko-KR', 'Korean'], ['zh-CN', 'Chinese'],
].map(([code, name]) => ({ code, name }));
const language = (code: string) => LANGUAGES.find(l => l.code === code) ?? LANGUAGES[0];
const nativeGuess = () => LANGUAGES.find(l => navigator.languages.some(n => n.slice(0, 2) === l.code.slice(0, 2) && l.code !== 'en-US')) ?? LANGUAGES[1];

const LEVEL_TEXT = { A2: ['I say short, simple sentences', 'A2'], B1: ['I get by, with many pauses', 'B1'], B2: ['I explain most things, not always clearly', 'B2'], C1: ['I am fluent and want to be precise', 'C1'] } as const;
const STRUGGLE_TEXT: Record<(typeof STRUGGLES)[number], string> = {
  freeze: 'I know it, but I freeze', mistakes: 'I make many mistakes', structure: 'My answers get messy', pronunciation: 'People ask me to repeat', vocabulary: 'I miss the right word', listening: 'I get lost when others speak fast',
};
const OTHER = '';

/** The questions behind the plan. Also used later to change the answers. */
export function Setup({ onClose }: { onClose?: () => void }) {
  const { state, refresh } = useApp(), old = state.profile;
  const { data: packs, error: packError, reload } = useData<PackInfo[]>('/packs');
  const [step, setStep] = useState(0), [error, setError] = useState<ApiError | null>(null), [plan, setPlan] = useState<Plan | null>(null), [ownTopic, setOwnTopic] = useState(''), [joining, setJoining] = useState(false);
  const { run, job, error: jobError, clear } = useJob<Plan>();
  const [p, setP] = useState<Profile>(old ?? {
    subject: '', packId: '', target: LANGUAGES[0], native: nativeGuess(), level: 'B1', struggles: ['freeze'], goal: '', role: '', topics: [], minutes: 30, sessionsPerUnit: 5,
  });
  const set = (c: Partial<Profile>) => setP(x => ({ ...x, ...c })), pack = packs?.find(x => x.id === p.packId);
  useEffect(() => { if (packs?.length && !old && !p.subject) set({ packId: packs[0].id, subject: packs[0].title, target: packs[0].target }); }, [packs]);
  useEffect(() => { scrollTo(0, 0); }, [step, plan]);
  const agentReady = state.agent && state.agent.state === 'ready', byHand = state.agent?.id === 'manual';

  const build = async (useAgent: boolean) => {
    setError(null); clear();
    try {
      await api('/profile', { method: 'PUT', json: p });
      const r = await api<{ plan?: Plan; job?: Job }>('/plan', { json: { useAgent } });
      const made = r.plan ?? await run(async () => r.job!);
      if (made) setPlan(made);
    } catch (e) { setError(e as ApiError); }
  };
  const leave = async (to: string) => { await refresh(); onClose?.(); go(to); };

  if (plan) return (
    <Frame step={5} onClose={undefined}>
      <h1>Your first {plural(plan.units.length, 'topic')}</h1>
      <p className="lead">{plan.summary}</p>
      <ol className="group unit-list">{plan.units.map((u, i) => <li key={i}><strong>{u.title}</strong><p>{u.outcome}</p>{u.why && <p className="hint">{u.why}</p>}</li>)}</ol>
      <h2>What to work on every day</h2>
      <ul className="group focus">{plan.focus.map(f => <li key={f.name}><strong>{f.name}</strong><span>{f.why}</span></li>)}</ul>
      <div className="row"><Button icon="next" onClick={() => void leave('/')}>Go to today</Button></div>
    </Frame>
  );

  const steps = [
    <div key="what">
      <h1>What do you want to say with confidence?</h1>
      <p className="lead">Here you train to explain things out loud, with the AI agent you already have.</p>
      <Problem error={packError} onRetry={reload} />
      {packs && <Choice label="Pick a subject" value={p.packId} onChange={id => { const k = packs.find(x => x.id === id); set(k ? { packId: k.id, subject: k.title, target: k.target, topics: [] } : { packId: OTHER, subject: '', topics: [] }); }}
        options={[...packs.map(k => ({ value: k.id, label: k.title, hint: k.description })), { value: OTHER, label: 'Something else', hint: 'Your agent writes the lessons for any subject, in any language.' }]} />}
      {p.packId === OTHER && <Field label="Your subject" hint="For example: Spanish for nurses, French for wine tours, how to pitch a startup.">{id => <input id={id} value={p.subject} maxLength={120} onChange={e => set({ subject: e.target.value })} />}</Field>}
      <div className="two">
        <Field label="You will speak in">{id => <select id={id} value={p.target.code} onChange={e => set({ target: language(e.target.value) })}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}</select>}</Field>
        <Field label="Your first language">{id => <select id={id} value={p.native.code} onChange={e => set({ native: language(e.target.value) })}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}</select>}</Field>
      </div>
    </div>,
    <div key="level">
      <h1>How does speaking feel today?</h1>
      <Choice label="Pick the closest one" value={p.level} onChange={level => set({ level })} options={LEVELS.map(l => ({ value: l, label: LEVEL_TEXT[l][0], hint: LEVEL_TEXT[l][1] }))} />
      <Checks label="What gets in your way?" value={p.struggles} onChange={struggles => set({ struggles })} options={STRUGGLES.map(s => ({ value: s, label: STRUGGLE_TEXT[s] }))} />
    </div>,
    <div key="goal">
      <h1>What is it for?</h1>
      <Field label="Your goal" hint="One sentence is enough. Your agent uses it to choose topics.">{id => <textarea id={id} rows={2} maxLength={600} value={p.goal} placeholder="Join a team that works in English" onChange={e => set({ goal: e.target.value })} />}</Field>
      <Field label="Your work">{id => <input id={id} maxLength={200} value={p.role} placeholder="Full-stack developer" onChange={e => set({ role: e.target.value })} />}</Field>
      {pack && <Checks label="Start with these topics (optional)" value={p.topics.filter(t => pack.topics.some(x => x.id === t))} onChange={ids => set({ topics: [...ids, ...p.topics.filter(t => !pack.topics.some(x => x.id === t))] })} options={pack.topics.map(t => ({ value: t.id, label: t.title }))} />}
      <Field label={pack ? 'Add your own topic' : 'What topics do you want first?'}>
        {id => <form className="row" onSubmit={e => { e.preventDefault(); const t = ownTopic.trim(); if (t && !p.topics.includes(t) && p.topics.length < 20) set({ topics: [...p.topics, t] }); setOwnTopic(''); }}>
          <input id={id} value={ownTopic} maxLength={120} placeholder="Database indexes" onChange={e => setOwnTopic(e.target.value)} /><Button type="submit" look="line" disabled={!ownTopic.trim()}>Add</Button>
        </form>}
      </Field>
      <ul className="chips">{p.topics.filter(t => !pack?.topics.some(x => x.id === t)).map(t => <li key={t}>{t}<Button small look="plain" icon="close" aria-label={`Remove ${t}`} onClick={() => set({ topics: p.topics.filter(x => x !== t) })} /></li>)}</ul>
    </div>,
    <div key="time">
      <h1>How much time on a normal day?</h1>
      <Choice label="Minutes" look="bar" value={p.minutes} onChange={m => set({ minutes: m })} options={[10, 20, 30, 45, 60].map(m => ({ value: m, label: `${m} min` }))} />
      <SessionTape minutes={blockMinutes(p.minutes, false)} />
      <p>Red is you talking. That is always the longest part.</p>
      <Choice label="How long do you stay with one topic?" value={p.sessionsPerUnit <= 4 ? 3 : p.sessionsPerUnit === 5 ? 5 : 7} onChange={n => set({ sessionsPerUnit: n })} options={[
        { value: 3, label: '3 sessions', hint: 'Explain it, roleplay it, then say it three times against the clock.' },
        { value: 5, label: '5 sessions', hint: 'Also react to what you heard, and compare your first recording with your last.' },
        { value: 7, label: '7 sessions', hint: 'Also write about it, and use it with a real person.' },
      ]} />
      <p>The plan moves when you finish a session, not when the calendar does. Miss three days and you continue where you stopped. On a bad day there is a 10-minute version.</p>
    </div>,
    <div key="agent">
      <h1>Which agent coaches you?</h1>
      <p className="lead">It writes your lessons, plays the other person in a roleplay and corrects what you say. {state.on === 'website' ? 'You can change this later in Settings.' : 'This app never sees your password or keys.'}</p>
      <AgentPicker />
    </div>,
  ];
  const ok = [p.subject.trim().length >= 2, true, true, true, true][step], last = step === steps.length - 1;
  return (
    <Frame step={step} onClose={onClose}>
      {steps[step]}
      <Problem error={error} />
      <JobPanel job={job} error={jobError} onRetry={() => void build(true)} />
      {!job && <div className="row setup-next">
        {step > 0 && <Button look="plain" icon="back" onClick={() => setStep(step - 1)}>Back</Button>}
        {!last && <Button icon="next" disabled={!ok} onClick={() => setStep(step + 1)}>Continue</Button>}
        {step === 0 && !old && <Button look="plain" onClick={() => setJoining(true)}>I already use this on another computer</Button>}
        {/* Copying a request by hand is the long way, so a ready-made plan comes first then. */}
        {last && pack && byHand ? <><Button icon="next" onClick={() => void build(false)}>Use the ready-made plan</Button><Button look="line" icon="spark" onClick={() => void build(true)}>Build my own plan</Button></>
          : last && <><Button icon="spark" disabled={!agentReady} onClick={() => void build(true)}>Build my plan</Button><Button look="line" onClick={() => void build(false)}>{pack ? 'Use the ready-made plan' : 'Start without an agent'}</Button></>}
        {last && old && onClose && <Button look="plain" onClick={async () => { await api('/profile', { method: 'PUT', json: p }); await leave('/settings'); }}>Save and keep my plan</Button>}
      </div>}
      {joining && <Join onClose={() => setJoining(false)} />}
    </Frame>
  );
}

const Frame = ({ step, children, onClose }: { step: number; children: React.ReactNode; onClose?: () => void }) => (
  <main className="setup">
    <header><Logo /><strong>Learn With<br />Your Agent</strong><span className="setup-steps" aria-label={`Step ${Math.min(5, step + 1)} of 5`}>{[0, 1, 2, 3, 4].map(i => <i key={i} data-on={i <= step} />)}</span>{onClose && <Button small look="line" icon="close" aria-label="Close" onClick={onClose} />}</header>
    {children}
  </main>
);
