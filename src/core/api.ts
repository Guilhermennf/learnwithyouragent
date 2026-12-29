// The routes of the app. On a computer a small server answers them (src/server/http.ts). In the demo of the website the
// very same routes run inside the page (src/web/local). What differs between the two comes in as a Host.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  BLOCKS, CardDraftsSchema, DRILLS, FeedbackSchema, LessonSchema, LOOKS, PhraseSchema, PicksSchema, PlanAnswerSchema, ProfileSchema, QueriesSchema, RoleplaySchema, TurnSchema,
  type AppState, type Pack, type Profile, type Settings, type VoiceStatus,
} from '../shared/schema.ts';
import type { Mark } from '../shared/cues.ts';
import { later, t } from '../shared/i18n.ts';
import { sameLanguage } from '../shared/languages.ts';
import { purposesIn } from '../shared/purposes.ts';
import type { Agents } from './agents.ts';
import { importCards, type AnkiPreview } from './anki.ts';
import { exportAll, exportForAnki, mergeAll } from './backup.ts';
import { cardStore } from './cards.ts';
import { chatStore } from './chat.ts';
import { clipStore, parseTranscript, videoId, type Found } from './clips.ts';
import { uid, type DB } from './db.ts';
import { HintError, jobRunner } from './jobs.ts';
import { planStore } from './plan.ts';
import { cardsPrompt, coach, commonPrompt, feedbackPrompt, lessonPrompt, picksPrompt, planPrompt, queriesPrompt, turnPrompt } from './prompts.ts';
import { talkStore, type Recordings } from './talks.ts';
import { packFor, topicStore } from './topics.ts';

export const VOICES = [
  { id: 'af_heart', name: 'Heart', from: later('US, woman') }, { id: 'am_michael', name: 'Michael', from: later('US, man') },
  { id: 'bf_emma', name: 'Emma', from: later('UK, woman') }, { id: 'bm_george', name: 'George', from: later('UK, man') },
];

/** What the place around the app can do. A computer has programs, files and a natural voice. A page has a browser. */
export type Host = {
  on: AppState['on'];
  agents: Agents;
  voice: { status: () => VoiceStatus; /** null means: let the browser read it */ speak: (text: string, voice: string, fallback: string, urgent: boolean) => Promise<{ url: string; marks: Mark[] } | null> };
  recordings: Recordings & { send: (c: Context, name: string) => Response | Promise<Response> };
  youtube: { /** null when the video does not exist */ lookup: (id: string) => Promise<{ title: string; channel: string } | null>; search: (query: string, signal: AbortSignal) => Promise<Found[]> };
  anki: { profiles: () => string[]; readProfile: (name: string) => Promise<AnkiPreview>; readPackage: (file: Uint8Array) => Promise<AnkiPreview> };
  /** More for every screen, see AppState. */
  state?: () => Partial<AppState>;
  /** More for the settings screen. */
  setup: (c: Context) => object;
  /** Says what is wrong with new settings, or null. */
  check?: (changes: Partial<Settings>, c: Context) => string | null;
  /** Called when there is something new to sync. */
  changed?: () => void;
};

export const missing = (c: Context) => c.json({ error: t('Not found.') }, 404);
export const body = async <T>(c: Context, schema: z.ZodType<T>): Promise<T> => schema.parse(await c.req.json().catch(() => null));
export const failed = (e: Error, c: Context) => {
  if (e instanceof z.ZodError) return c.json({ error: z.prettifyError(e) }, 400);
  if (!(e instanceof HintError)) console.error(e);
  return c.json({ error: e.message, hint: e instanceof HintError ? e.hint : undefined }, e instanceof HintError ? 409 : 500);
};

export function appRoutes(db: DB, packs: Pack[], host: Host) {
  const topics = topicStore(db, packs), plans = planStore(db, topics), cards = cardStore(db), talks = talkStore(db, host.recordings), clips = clipStore(db);
  const agent = host.agents, jobs = jobRunner(), previews = new Map<string, AnkiPreview>();
  void agent.list().catch(() => {}); // ready before the first screen asks

  const app = new Hono();
  app.onError(failed);

  const me = () => { const p = plans.profile(); if (!p) throw new HintError(t('Answer the first questions before this.'), t('Open the app and finish the setup.')); return p; };
  /** The natural voice only knows English. Every other language is read by the learner's browser. */
  const english = () => (plans.profile()?.target.code ?? 'en').startsWith('en');
  const speak = async (text: string, urgent = true) => (english() ? host.voice.speak(text, db.settings.get().voice, topics.pack()?.voice ?? 'af_heart', urgent) : null);

  /* ---------- state, profile, settings ---------- */

  app.get('/api/state', async c => c.json<AppState>({
    on: host.on, profile: plans.profile(), plan: plans.current(), settings: db.settings.get(), voice: host.voice.status(), agent: await agent.current(),
    session: plans.open(), next: plans.next(), ...cards.counts(), week: plans.week(), ...host.state?.(),
  }));
  app.get('/api/packs', c => c.json(packs.map(p => ({ id: p.id, title: p.title, description: p.description, target: p.target, purposes: p.purposes, topics: p.topics.map(x => ({ id: x.id, title: x.title, group: x.group })) }))));
  /** Saves the answers together with the ready-made lessons that fit them. */
  const remember = (p: Profile, used?: string[]) => { const saved = { ...p, packId: packFor(packs, p, used) || p.packId }; db.kv.set('profile', saved); return saved; };
  app.put('/api/profile', async c => c.json(remember({ ...await body(c, ProfileSchema), packId: '' })));

  const SettingsPatch = z.object({
    look: z.enum(LOOKS), agent: z.string().regex(/^[a-z]{2,20}$/), model: z.string().regex(/^[\w.:/~@+-]{0,120}$/), voice: z.enum(VOICES.map(v => v.id) as [string, ...string[]]),
    rate: z.number().min(0.5).max(1.3), newPerDay: z.number().int().min(0).max(50), retention: z.number().min(0.8).max(0.95),
    transcriber: z.enum(['auto', 'browser', 'local', 'type']), syncDir: z.string().max(500),
  }).partial();
  app.put('/api/settings', async c => {
    const s = await body(c, SettingsPatch), bad = host.check?.(s, c);
    if (bad) return c.json({ error: bad }, 400);
    const saved = db.settings.set(s);
    if (s.syncDir) host.changed?.();
    return c.json(saved);
  });
  app.get('/api/agents/used', c => c.json(agent.used()));
  app.get('/api/usage', async c => c.json(await agent.usage()));
  app.get('/api/setup', async c => c.json({ agents: await agent.list(c.req.query('fresh') === '1'), voices: VOICES.map(v => ({ id: v.id, label: `${v.name} (${t(v.from)})` })), ...host.setup(c) }));

  /* ---------- plan and sessions ---------- */

  let planning = '';
  app.post('/api/plan', async c => {
    const { useAgent } = await body(c, z.object({ useAgent: z.boolean() })), p = me();
    jobs.cancel(planning); // only the last request counts: an older one must not replace the plan when it is done
    if (!useAgent) return c.json({ plan: plans.save(plans.starter(p.purposes.length ? p : remember({ ...p, purposes: purposesIn(p.goal) })), 'starter') });
    // Somebody who answered in their own words ticked nothing. The AI then also sees the ready-made lessons, and says which answers the words stand for.
    const known = topics.list(), offered = p.purposes.length || p.level === 'A1' ? [] : packs.filter(k => sameLanguage(k.target.code, p.target.code)).flatMap(k => k.topics).filter(x => !known.some(k => k.id === x.id));
    const job = jobs.start(t('Building your plan'), async ctx => {
      const { data: { purposes, struggles, ...draft }, by } = await agent.ask(ctx, 'plan', PlanAnswerSchema, coach(p), planPrompt(p, [...known, ...offered], plans.history()));
      ctx.signal.throwIfAborted();
      const now = me();
      remember({ ...now, purposes: now.purposes.length ? now.purposes : purposes, struggles: now.struggles.length ? now.struggles : struggles }, draft.units.map(u => u.topicId));
      return plans.save(draft, by);
    });
    planning = job.id;
    return c.json({ job });
  });
  app.post('/api/sessions', async c => { const { short } = await body(c, z.object({ short: z.boolean() })); const s = plans.start(short, cards.counts()); return s ? c.json(s) : missing(c); });
  app.post('/api/sessions/:id/block', async c => {
    const b = await body(c, z.object({ block: z.enum(BLOCKS), minutes: z.number().min(0).max(240) })), s = plans.finishBlock(c.req.param('id')!, b.block, b.minutes);
    return s ? c.json(s) : missing(c);
  });
  app.post('/api/sessions/:id/finish', c => { plans.finish(c.req.param('id')!); host.changed?.(); return c.json({ ok: true, week: plans.week() }); });

  /* ---------- the chat ---------- */

  const chat = chatStore(db, { topics, plans, cards, remember });
  let chatting = '';
  app.get('/api/chat', c => c.json(chat.read()));
  app.post('/api/chat', async c => {
    const { text } = await body(c, z.object({ text: z.string().trim().min(1).max(4000) })), p = me(), place = chat.place();
    if (!place) throw new HintError(t('Answer the first questions before this.'), t('Open the app and finish the setup.'));
    jobs.cancel(chatting); // one question at a time
    const job = jobs.start(t('{name} is thinking', { name: t('Your AI') }), async ctx => {
      const { data } = await agent.ask(ctx, 'chat', chat.schema(), coach(p), chat.prompt(text));
      ctx.signal.throwIfAborted();
      if ((data.units.length || data.remove.length) && chat.place() !== place) throw new HintError(t('Your plan changed while your AI was thinking.'), t('Send your message again.'));
      return chat.answer(text, data);
    });
    chatting = job.id;
    return c.json(job);
  });
  app.post('/api/chat/undo', c => c.json(chat.undo()));
  app.delete('/api/chat', c => { jobs.cancel(chatting); chat.clear(); return c.json(chat.read()); });

  /* ---------- topics and lessons ---------- */

  app.get('/api/topics', c => c.json(topics.list()));
  app.post('/api/topics', async c => c.json(topics.create({ ...await body(c, z.object({ title: z.string().trim().min(2).max(120), notes: z.string().max(4000).default('') })), source: 'you' })));
  /** A topic that is gone leaves the plan too, so no session waits for a lesson that nobody can write. */
  app.delete('/api/topics/:id', c => { const id = c.req.param('id')!; db.tx(() => { topics.remove(id); if (!topics.get(id) && plans.current() && plans.profile()) plans.change([], [id]); }); return c.json({ ok: true }); });
  app.post('/api/topics/:id/lesson', c => {
    const topic = topics.get(c.req.param('id')!), p = me();
    if (!topic) return missing(c);
    return c.json(jobs.start(t('Writing a lesson about {topic}', { topic: topic.title }), async ctx => {
      const { data, by } = await agent.ask(ctx, 'lesson', LessonSchema, coach(p), lessonPrompt(p, topic));
      for (const s of [...data.scenes.map(x => x.say), ...data.phrases.map(x => x.text)]) void speak(s, false).catch(() => {}); // ready before the learner presses play
      return topics.saveLesson(topic.id, data, by);
    }));
  });

  /* ---------- cards ---------- */

  app.get('/api/cards', c => c.json(cards.list(c.req.query('search') ?? '')));
  app.post('/api/cards', async c => {
    const b = await body(c, z.object({ cards: z.array(PhraseSchema.extend({ said: z.string().max(400).optional() })).min(1).max(40), source: z.enum(['you', 'agent', 'lesson', 'talk']), topicId: z.string().nullable().default(null) }));
    return c.json(b.cards.map(p => cards.fromPhrase(p, { source: b.source, topicId: b.topicId })));
  });
  app.post('/api/cards/draft', async c => {
    const { notes } = await body(c, z.object({ /** without notes: the most used words of the language */ notes: z.string().trim().min(3).max(12_000).optional() })), p = me();
    return c.json(jobs.start(t('Writing your cards'), async ctx => (await agent.ask(ctx, 'cards', CardDraftsSchema, coach(p), notes ? cardsPrompt(p, notes) : commonPrompt(p, cards.sentences(120)))).data));
  });
  app.patch('/api/cards/:id', async c => {
    const text = z.string().max(4000), saved = cards.edit(c.req.param('id')!, await body(c, z.object({ front: text.min(1), hint: text, back: text.min(1), note: text, deck: text, suspended: z.boolean() }).partial()));
    return saved ? c.json(saved) : missing(c);
  });
  app.delete('/api/cards/:id', c => { cards.remove(c.req.param('id')!); return c.json({ ok: true }); });
  app.get('/api/review', c => c.json(cards.queue(Math.min(200, Number(c.req.query('limit')) || 30))));
  app.post('/api/review/undo', c => { const card = cards.undo(); return card ? c.json(card) : missing(c); });
  app.post('/api/review/:id', async c => {
    const { grade, ms } = await body(c, z.object({ grade: z.number().int().min(1).max(4), ms: z.number().min(0) })), card = cards.review(c.req.param('id')!, grade, Math.round(ms));
    return card ? c.json({ card, ...cards.counts() }) : missing(c);
  });

  /* ---------- talks and feedback ---------- */

  app.get('/api/talks', c => c.json(talks.list()));
  app.get('/api/progress', c => c.json({ weekly: talks.weekly(), talks: talks.list(200) }));
  app.post('/api/talks', async c => c.json(talks.add(await body(c, z.object({
    topicId: z.string().nullable(), sessionId: z.string().nullable(), mode: z.enum([...DRILLS, 'free', 'shadow']), prompt: z.string().max(1000), round: z.number().int().min(1).max(20),
    seconds: z.number().min(0).max(3600), spoken: z.number().min(0).max(3600), pauses: z.number().int().min(0).max(1000), transcript: z.string().max(20_000),
  })))));
  app.put('/api/talks/:id/audio', async c => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > 60 * 1024 * 1024) return c.json({ error: t('This recording is too large.') }, 413);
    return await talks.setAudio(c.req.param('id')!, c.req.header('content-type') ?? '', bytes) ? c.json({ ok: true }) : missing(c);
  });
  app.get('/api/talks/:id/audio', c => { const name = talks.audioFile(c.req.param('id')!); return name ? host.recordings.send(c, name) : missing(c); });
  app.put('/api/talks/:id/transcript', async c => { talks.setTranscript(c.req.param('id')!, (await body(c, z.object({ transcript: z.string().max(20_000) }))).transcript); return c.json({ ok: true }); });
  app.delete('/api/talks/:id', c => { talks.remove(c.req.param('id')!); return c.json({ ok: true }); });
  app.post('/api/talks/:id/feedback', c => {
    const talk = talks.get(c.req.param('id')!), p = me();
    if (!talk) return missing(c);
    return c.json(jobs.start(t('Listening to what you said'), async ctx => {
      const { data } = await agent.ask(ctx, 'feedback', FeedbackSchema, coach(p), feedbackPrompt(p, talk));
      return talks.setFeedback(talk.id, data);
    }));
  });
  app.post('/api/turn', async c => {
    const { roleplay, turns } = await body(c, z.object({ roleplay: RoleplaySchema, turns: z.array(z.object({ who: z.enum(['you', 'partner']), text: z.string().max(4000) })).max(40) })), p = me();
    return c.json(jobs.start(t('{name} is thinking', { name: roleplay.partner }), async ctx => (await agent.ask(ctx, 'roleplay', TurnSchema, coach(p), turnPrompt(roleplay, turns))).data));
  });

  /* ---------- clips from real speakers ---------- */

  app.get('/api/clips', c => c.json(clips.list()));
  app.post('/api/clips', async c => {
    const b = await body(c, z.object({ url: z.string().max(500), topicId: z.string().nullable().default(null) })), id = videoId(b.url);
    if (!id) return c.json({ error: t('That is not a YouTube link.') }, 400);
    const info = await host.youtube.lookup(id);
    return info ? c.json(clips.add({ videoId: id, ...info, topicId: b.topicId })) : c.json({ error: t('This video does not exist or cannot be played outside YouTube.') }, 400);
  });
  app.post('/api/clips/find', async c => {
    const topic = topics.get((await body(c, z.object({ topicId: z.string() }))).topicId), p = me();
    if (!topic) return missing(c);
    return c.json(jobs.start(t('Finding videos about {topic}', { topic: topic.title }), async ctx => {
      const { queries } = (await agent.ask(ctx, 'videos', QueriesSchema, coach(p), queriesPrompt(p, topic.title, topic.outcome))).data;
      const found = new Map<string, Found>((await Promise.all(queries.map(q => host.youtube.search(q, ctx.signal)))).flat().map(v => [v.id, v]));
      if (!found.size) return { clips: [], queries };
      const { picks } = (await agent.ask(ctx, 'videos', PicksSchema, coach(p), picksPrompt(topic.title, [...found.values()]))).data;
      const added = [];
      for (const pick of picks) {
        const v = found.get(pick.id), info = v && await host.youtube.lookup(v.id); // an id the agent made up is dropped here
        if (v && info) added.push(clips.add({ videoId: v.id, ...info, seconds: v.seconds, topicId: topic.id, why: pick.why, focus: pick.focus }));
      }
      return { clips: added, queries };
    }));
  });
  app.patch('/api/clips/:id', async c => {
    const b = await body(c, z.object({ title: z.string().trim().min(1).max(200), channel: z.string().trim().max(120), transcript: z.string().max(400_000), loopStart: z.number().min(0), loopEnd: z.number().min(0) }).partial());
    const segments = b.transcript === undefined ? undefined : parseTranscript(b.transcript);
    if (segments && !segments.length) return c.json({ error: t('No times found. On YouTube, open "Show transcript" and copy everything, including the times.') }, 400);
    const { transcript: _, ...rest } = b, clip = clips.edit(c.req.param('id')!, { ...rest, segments });
    return clip ? c.json(clip) : missing(c);
  });
  app.delete('/api/clips/:id', c => { clips.remove(c.req.param('id')!); return c.json({ ok: true }); });

  /* ---------- voice ---------- */

  app.post('/api/voice/speak', async c => {
    const { text } = await body(c, z.object({ text: z.string().trim().min(1).max(4000) }));
    return c.json(await speak(text).catch(() => null) ?? { url: null, marks: [] });
  });
  /** Speaks ahead of time, so the next line starts at once. */
  app.post('/api/voice/prepare', async c => {
    const { texts } = await body(c, z.object({ texts: z.array(z.string().min(1).max(4000)).max(40) }));
    for (const text of texts) void speak(text, false).catch(() => {});
    return c.json({ ok: true });
  });

  /* ---------- Anki and backup ---------- */

  const keepPreview = (p: AnkiPreview) => {
    previews.clear();
    const token = uid();
    previews.set(token, p);
    return { token, cards: p.cards.length, decks: p.decks, reviews: p.reviews, media: p.media, empty: p.empty, sample: p.cards.slice(0, 3).map(x => ({ front: x.front, back: x.back })) };
  };
  app.get('/api/anki/profiles', c => c.json(host.anki.profiles()));
  app.post('/api/anki/preview', async c => {
    const name = c.req.query('profile');
    if (name) return host.anki.profiles().includes(name) ? c.json(keepPreview(await host.anki.readProfile(name))) : missing(c);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    try { return c.json(keepPreview(await host.anki.readPackage(bytes))); }
    catch (e) { return c.json({ error: e instanceof HintError ? e.message : t('This file could not be read. Export it from Anki as .apkg or .colpkg.') }, 400); }
  });
  app.post('/api/anki/import', async c => {
    const b = await body(c, z.object({ token: z.string(), keepSchedule: z.boolean(), decks: z.array(z.string()).optional() })), p = previews.get(b.token);
    if (!p) return c.json({ error: t('Open the file again.') }, 409);
    return c.json(importCards(db, b.decks ? p.cards.filter(x => b.decks!.includes(x.deck)) : p.cards, b.keepSchedule));
  });
  const stamp = () => new Date().toISOString().slice(0, 10);
  app.get('/api/export/backup', c => { c.header('Content-Disposition', `attachment; filename="backup-${stamp()}.learnwithyouragent.json"`); return c.json(exportAll(db)); });
  app.get('/api/export/anki', c => c.body(exportForAnki(db), 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="learnwithyouragent-cards-${stamp()}.txt"` }));
  app.post('/api/import/backup', async c => {
    try { return c.json({ changed: mergeAll(db, await c.req.json()) }); } catch (e) { return c.json({ error: e instanceof HintError ? e.message : t('This is not a Learn With Your Agent backup.') }, 400); }
  });

  /* ---------- jobs ---------- */

  app.get('/api/jobs/:id', c => { const j = jobs.get(c.req.param('id')!); return j ? c.json(j) : missing(c); });
  app.post('/api/jobs/:id/answer', async c => jobs.answer(c.req.param('id')!, (await body(c, z.object({ text: z.string().min(1).max(100_000) }))).text) ? c.json({ ok: true }) : missing(c));
  app.delete('/api/jobs/:id', c => jobs.cancel(c.req.param('id')!) ? c.json({ ok: true }) : missing(c));
  return { app, topics, jobs, speak, english };
}
