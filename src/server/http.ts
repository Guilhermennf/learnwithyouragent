import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  BLOCKS, CardDraftsSchema, DRILLS, FeedbackSchema, LessonSchema, LOOKS, PhraseSchema, PicksSchema, PlanDraftSchema, ProfileSchema, QueriesSchema, RoleplaySchema, TurnSchema,
  type AppState, type Pack,
} from '../shared/schema.ts';
import { access, secureHeaders } from './access.ts';
import { agents } from './agent/index.ts';
import { cardsPrompt, coach, feedbackPrompt, lessonPrompt, picksPrompt, planPrompt, queriesPrompt, turnPrompt } from './agent/prompts.ts';
import { findProfiles, importCards, readCollection, withPackage, withProfile, type AnkiPreview } from './anki.ts';
import { cardStore } from './cards.ts';
import { clipStore, lookup, parseTranscript, search, videoId, type Found } from './clips.ts';
import type { DB } from './db.ts';
import { HintError, jobRunner } from './jobs.ts';
import { HOME, paths } from './paths.ts';
import { planStore } from './plan.ts';
import { exportAll, exportForAnki, folderSync, mergeAll } from './sync.ts';
import { talkStore } from './talks.ts';
import { topicStore } from './topics.ts';
import { voiceEngine, VOICES } from './voice.ts';
import { renderVideo, videoFile, videoInfo, videoTools } from './video.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'audio/webm', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.mp4': 'video/mp4',
};

/** Range requests matter: Safari refuses to play media without them. */
function sendFile(c: Context, file: string, cache = 'no-cache') {
  const { size } = statSync(file), type = TYPES[extname(file)] ?? 'application/octet-stream';
  const range = c.req.header('range')?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0, end = size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) return c.body(null, 416, { 'Content-Range': `bytes */${size}` });
  }
  return c.body(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, range ? 206 : 200, {
    'Content-Type': type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': cache, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  });
}

export function createApp({ db, packs, lan = false, hosts = [], port = 4747 }: { db: DB; packs: Pack[]; lan?: boolean; hosts?: string[]; port?: number }) {
  const topics = topicStore(db, packs), plans = planStore(db, topics), cards = cardStore(db), talks = talkStore(db), clips = clipStore(db);
  const agent = agents(db), jobs = jobRunner(), voice = voiceEngine(), sync = folderSync(db), gate = access(db, { lan, hosts });
  void agent.list().catch(() => {}); // ready before the first screen asks
  for (const p of packs) voice.addPackAudio(p.id);
  const previews = new Map<string, AnkiPreview>();

  const app = new Hono();
  app.use(secureHeaders, gate.guard);
  app.onError((e, c) => {
    if (e instanceof z.ZodError) return c.json({ error: z.prettifyError(e) }, 400);
    if (!(e instanceof HintError)) console.error(e);
    return c.json({ error: e.message, hint: e instanceof HintError ? e.hint : undefined }, e instanceof HintError ? 409 : 500);
  });

  const body = async <T>(c: Context, schema: z.ZodType<T>): Promise<T> => schema.parse(await c.req.json().catch(() => null));
  const me = () => { const p = plans.profile(); if (!p) throw new HintError('Answer the first questions before this.', 'Open the app and finish the setup.'); return p; };
  const missing = (c: Context) => c.json({ error: 'Not found.' }, 404);
  /** The natural voice only knows English. Every other language is read by the learner's browser. */
  const english = () => (plans.profile()?.target.code ?? 'en').startsWith('en');
  const speak = async (text: string, urgent = true) => (english() ? voice.speak(text, db.settings.get().voice, topics.pack()?.voice ?? 'af_heart', urgent) : null);

  /* ---------- state, profile, settings ---------- */

  app.get('/api/state', async c => c.json<AppState>({
    profile: plans.profile(), plan: plans.current(), settings: db.settings.get(), voice: voice.status(), agent: await agent.current(),
    session: plans.open(), next: plans.next(), ...cards.counts(), week: plans.week(),
  }));
  app.get('/api/packs', c => c.json(packs.map(p => ({ id: p.id, title: p.title, description: p.description, target: p.target, topics: p.topics.map(t => ({ id: t.id, title: t.title, group: t.group })) }))));
  app.put('/api/profile', async c => { const p = await body(c, ProfileSchema); db.kv.set('profile', p); return c.json(p); });

  const SettingsPatch = z.object({
    look: z.enum(LOOKS), agent: z.enum(['auto', 'claude', 'codex', 'manual']), model: z.string().regex(/^[\w.:/-]{0,80}$/), voice: z.enum(VOICES.map(v => v.id) as [string, ...string[]]),
    rate: z.number().min(0.5).max(1.3), newPerDay: z.number().int().min(0).max(50), retention: z.number().min(0.8).max(0.95),
    transcriber: z.enum(['auto', 'browser', 'local', 'type']), syncDir: z.string().max(500),
  }).partial();
  app.put('/api/settings', async c => {
    const s = await body(c, SettingsPatch), bad = s.syncDir ? sync.check(s.syncDir) : null;
    if (bad) return c.json({ error: bad }, 400);
    const saved = db.settings.set(s);
    if (s.syncDir) sync.run();
    return c.json(saved);
  });
  app.get('/api/setup', async c => c.json({ agents: await agent.list(c.req.query('fresh') === '1'), here: gate.here(c), voices: VOICES, video: videoTools(), lastSync: db.local.get<number>('lastSync'), home: HOME, mcp: `node --disable-warning=ExperimentalWarning "${process.argv[1]}" mcp` }));

  let signingIn: { id: string; job: string } | null = null;
  app.post('/api/agents/:id/sign-in', async c => {
    // The window opens on the computer the app runs on, so only the person in front of it may ask for one.
    if (!gate.here(c)) return c.json({ error: 'Sign in on the computer where the app runs.' }, 403);
    const wanted = (await agent.list()).find(a => a.id === c.req.param('id') && a.state !== 'missing' && a.id !== 'manual');
    if (!wanted) return missing(c);
    const open = signingIn?.id === wanted.id ? jobs.get(signingIn.job) : null; // a second click must not open a second window
    if (open?.status === 'running') return c.json(open);
    const job = jobs.start(`Sign in to ${wanted.label}`, ctx => agent.signIn(ctx, wanted.id), 'Follow the window that just opened. It may take you to your browser. This page continues by itself.');
    signingIn = { id: wanted.id, job: job.id };
    return c.json(job);
  });

  /* ---------- plan and sessions ---------- */

  app.post('/api/plan', async c => {
    const { useAgent } = await body(c, z.object({ useAgent: z.boolean() })), p = me();
    if (!useAgent) return c.json({ plan: plans.save(plans.starter(p), 'starter') });
    return c.json({ job: jobs.start('Building your plan', async ctx => {
      const { data, by } = await agent.ask(ctx, PlanDraftSchema, coach(p), planPrompt(p, topics.list(), plans.history()));
      return plans.save(data, by);
    }) });
  });
  app.post('/api/sessions', async c => { const { short } = await body(c, z.object({ short: z.boolean() })); const s = plans.start(short, cards.counts()); return s ? c.json(s) : missing(c); });
  app.post('/api/sessions/:id/block', async c => {
    const b = await body(c, z.object({ block: z.enum(BLOCKS), minutes: z.number().min(0).max(240) })), s = plans.finishBlock(c.req.param('id')!, b.block, b.minutes);
    return s ? c.json(s) : missing(c);
  });
  app.post('/api/sessions/:id/finish', c => { plans.finish(c.req.param('id')!); setTimeout(() => sync.run(), 200); return c.json({ ok: true, week: plans.week() }); });

  /* ---------- topics and lessons ---------- */

  app.get('/api/topics', c => c.json(topics.list()));
  app.post('/api/topics', async c => c.json(topics.create({ ...await body(c, z.object({ title: z.string().trim().min(2).max(120), notes: z.string().max(4000).default('') })), source: 'you' })));
  app.delete('/api/topics/:id', c => { topics.remove(c.req.param('id')!); return c.json({ ok: true }); });
  app.post('/api/topics/:id/lesson', c => {
    const t = topics.get(c.req.param('id')!), p = me();
    if (!t) return missing(c);
    return c.json(jobs.start(`Writing a lesson about ${t.title}`, async ctx => {
      const { data, by } = await agent.ask(ctx, LessonSchema, coach(p), lessonPrompt(t));
      for (const s of [...data.scenes.map(x => x.say), ...data.phrases.map(x => x.text)]) void speak(s, false).catch(() => {}); // ready before the learner presses play
      return topics.saveLesson(t.id, data, by);
    }));
  });

  /* ---------- lesson videos ---------- */

  const lookOf = (c: Context) => LOOKS.find(l => l === c.req.query('look')) ?? 'text';
  app.post('/api/topics/:id/video', c => {
    const t = topics.get(c.req.param('id')!);
    if (!t?.lesson) return missing(c);
    if (!english()) return c.json({ error: 'Videos need the natural voice, and it only speaks English for now.' }, 409);
    const { lesson } = t, look = lookOf(c);
    return c.json(jobs.start(`Making the video "${t.title}"`, async ctx => {
      const sound = [];
      for (const s of lesson.scenes) sound.push(await speak(s.say));
      return renderVideo({ topicId: t.id, title: t.title, lesson, look, sound, base: `http://127.0.0.1:${port}`, signal: ctx.signal, progress: p => ctx.agent(p) });
    }));
  });
  app.get('/api/topics/:id/video/info', c => c.json(videoInfo(c.req.param('id')!, lookOf(c))));
  app.get('/api/topics/:id/video', c => { const f = videoFile(c.req.param('id')!, lookOf(c)); return f && existsSync(f) ? sendFile(c, f) : missing(c); });
  app.get('/api/topics/:id/scenes', async c => {
    const t = topics.get(c.req.param('id')!);
    if (!t?.lesson) return missing(c);
    const sound = await Promise.all(t.lesson.scenes.map(s => speak(s.say)));
    return c.json({ lesson: t.lesson, marks: sound.map(s => s?.marks ?? null) });
  });

  /* ---------- cards ---------- */

  app.get('/api/cards', c => c.json(cards.list(c.req.query('search') ?? '')));
  app.post('/api/cards', async c => {
    const b = await body(c, z.object({ cards: z.array(PhraseSchema.extend({ said: z.string().max(400).optional() })).min(1).max(40), source: z.enum(['you', 'agent', 'lesson', 'talk']), topicId: z.string().nullable().default(null) }));
    return c.json(b.cards.map(p => cards.fromPhrase(p, { source: b.source, topicId: b.topicId })));
  });
  app.post('/api/cards/draft', async c => {
    const { notes } = await body(c, z.object({ notes: z.string().trim().min(3).max(12_000) })), p = me();
    return c.json(jobs.start('Writing your cards', async ctx => (await agent.ask(ctx, CardDraftsSchema, coach(p), cardsPrompt(notes))).data));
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
    if (bytes.length > 60 * 1024 * 1024) return c.json({ error: 'This recording is too large.' }, 413);
    return talks.setAudio(c.req.param('id')!, c.req.header('content-type') ?? '', bytes) ? c.json({ ok: true }) : missing(c);
  });
  app.get('/api/talks/:id/audio', c => { const f = talks.audioFile(c.req.param('id')!); return f && existsSync(f) ? sendFile(c, f) : missing(c); });
  app.put('/api/talks/:id/transcript', async c => { talks.setTranscript(c.req.param('id')!, (await body(c, z.object({ transcript: z.string().max(20_000) }))).transcript); return c.json({ ok: true }); });
  app.delete('/api/talks/:id', c => { talks.remove(c.req.param('id')!); return c.json({ ok: true }); });
  app.post('/api/talks/:id/feedback', c => {
    const t = talks.get(c.req.param('id')!), p = me();
    if (!t) return missing(c);
    return c.json(jobs.start('Listening to what you said', async ctx => {
      const { data } = await agent.ask(ctx, FeedbackSchema, coach(p), feedbackPrompt(t));
      talks.setFeedback(t.id, data);
      return data;
    }));
  });
  app.post('/api/turn', async c => {
    const { roleplay, turns } = await body(c, z.object({ roleplay: RoleplaySchema, turns: z.array(z.object({ who: z.enum(['you', 'partner']), text: z.string().max(4000) })).max(40) })), p = me();
    return c.json(jobs.start(`${roleplay.partner} is thinking`, async ctx => (await agent.ask(ctx, TurnSchema, coach(p), turnPrompt(roleplay, turns))).data));
  });

  /* ---------- clips from real speakers ---------- */

  app.get('/api/clips', c => c.json(clips.list()));
  app.post('/api/clips', async c => {
    const b = await body(c, z.object({ url: z.string().max(500), topicId: z.string().nullable().default(null) })), id = videoId(b.url);
    if (!id) return c.json({ error: 'That is not a YouTube link.' }, 400);
    const info = await lookup(id);
    return info ? c.json(clips.add({ videoId: id, ...info, topicId: b.topicId })) : c.json({ error: 'This video does not exist or cannot be played outside YouTube.' }, 400);
  });
  app.post('/api/clips/find', async c => {
    const t = topics.get((await body(c, z.object({ topicId: z.string() }))).topicId), p = me();
    if (!t) return missing(c);
    return c.json(jobs.start(`Finding videos about ${t.title}`, async ctx => {
      const { queries } = (await agent.ask(ctx, QueriesSchema, coach(p), queriesPrompt(t.title, t.outcome))).data;
      const found = new Map<string, Found>((await Promise.all(queries.map(q => search(q, ctx.signal)))).flat().map(v => [v.id, v]));
      if (!found.size) return { clips: [], queries };
      const { picks } = (await agent.ask(ctx, PicksSchema, coach(p), picksPrompt(t.title, [...found.values()]))).data;
      const added = [];
      for (const pick of picks) {
        const v = found.get(pick.id), info = v && await lookup(v.id); // an id the agent made up is dropped here
        if (v && info) added.push(clips.add({ videoId: v.id, ...info, seconds: v.seconds, topicId: t.id, why: pick.why, focus: pick.focus }));
      }
      return { clips: added, queries };
    }));
  });
  app.patch('/api/clips/:id', async c => {
    const b = await body(c, z.object({ transcript: z.string().max(400_000).optional(), loopStart: z.number().min(0).optional(), loopEnd: z.number().min(0).optional() }));
    const segments = b.transcript === undefined ? undefined : parseTranscript(b.transcript);
    if (segments && !segments.length) return c.json({ error: 'No timestamps found. On YouTube, open "Show transcript" and copy everything, including the times.' }, 400);
    const clip = clips.edit(c.req.param('id')!, { segments, loopStart: b.loopStart, loopEnd: b.loopEnd });
    return clip ? c.json(clip) : missing(c);
  });
  app.delete('/api/clips/:id', c => { clips.remove(c.req.param('id')!); return c.json({ ok: true }); });

  /* ---------- voice ---------- */

  app.post('/api/voice/speak', async c => {
    const { text } = await body(c, z.object({ text: z.string().trim().min(1).max(4000) }));
    const s = await speak(text).catch(() => null);
    return c.json(s ? { url: `/api/voice/audio/${s.key}`, marks: s.marks } : { url: null, marks: [] });
  });
  /** Speaks ahead of time, so the next line starts at once. */
  app.post('/api/voice/prepare', async c => {
    const { texts } = await body(c, z.object({ texts: z.array(z.string().min(1).max(4000)).max(40) }));
    for (const t of texts) void speak(t, false).catch(() => {});
    return c.json({ ok: true });
  });
  app.get('/api/voice/audio/:key', c => { const s = voice.byKey(c.req.param('key')!); return s ? sendFile(c, s.file, 'private, max-age=31536000, immutable') : missing(c); });
  app.post('/api/voice/transcribe', async c => {
    if (!voice.status().transcribe) return c.json({ error: 'Local transcription is not installed.' }, 409);
    const raw = await c.req.arrayBuffer();
    if (raw.byteLength > 16_000 * 4 * 600) return c.json({ error: 'Recordings can be at most ten minutes long.' }, 413);
    return c.json(await voice.transcribe(new Float32Array(raw), english()));
  });

  /* ---------- Anki, backup, sync ---------- */

  const keepPreview = (p: AnkiPreview) => {
    previews.clear();
    const token = randomUUID();
    previews.set(token, p);
    return { token, cards: p.cards.length, decks: p.decks, reviews: p.reviews, media: p.media, empty: p.empty, sample: p.cards.slice(0, 3).map(x => ({ front: x.front, back: x.back })) };
  };
  app.get('/api/anki/profiles', c => c.json(findProfiles().map(p => p.name)));
  app.post('/api/anki/preview', async c => {
    const name = c.req.query('profile');
    if (name) {
      const profile = findProfiles().find(p => p.name === name);
      return profile ? c.json(keepPreview(withProfile(profile.file, readCollection))) : missing(c);
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    try { return c.json(keepPreview(withPackage(bytes, readCollection))); }
    catch (e) { return c.json({ error: /Anki/.test((e as Error).message) ? (e as Error).message : 'This file could not be read. Export it from Anki as .apkg or .colpkg.' }, 400); }
  });
  app.post('/api/anki/import', async c => {
    const b = await body(c, z.object({ token: z.string(), keepSchedule: z.boolean(), decks: z.array(z.string()).optional() })), p = previews.get(b.token);
    if (!p) return c.json({ error: 'Open the file again.' }, 409);
    return c.json(importCards(db, b.decks ? p.cards.filter(x => b.decks!.includes(x.deck)) : p.cards, b.keepSchedule));
  });
  const stamp = () => new Date().toISOString().slice(0, 10);
  app.get('/api/export/backup', c => { c.header('Content-Disposition', `attachment; filename="backup-${stamp()}.learnwithyouragent.json"`); return c.json(exportAll(db)); });
  app.get('/api/export/anki', c => c.body(exportForAnki(db), 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="learnwithyouragent-cards-${stamp()}.txt"` }));
  app.post('/api/import/backup', async c => {
    try { return c.json({ changed: mergeAll(db, await c.req.json()) }); } catch (e) { return c.json({ error: e instanceof SyntaxError ? 'This is not a Learn With Your Agent backup.' : (e as Error).message }, 400); }
  });
  app.post('/api/sync', c => c.json(sync.run() ?? { error: 'Choose a sync folder first.' }));

  /* ---------- jobs ---------- */

  app.get('/api/jobs/:id', c => { const j = jobs.get(c.req.param('id')!); return j ? c.json(j) : missing(c); });
  app.post('/api/jobs/:id/answer', async c => jobs.answer(c.req.param('id')!, (await body(c, z.object({ text: z.string().min(1).max(100_000) }))).text) ? c.json({ ok: true }) : missing(c));
  app.delete('/api/jobs/:id', c => jobs.cancel(c.req.param('id')!) ? c.json({ ok: true }) : missing(c));
  app.all('/api/*', missing);

  /* ---------- the web app ---------- */

  app.get('*', c => {
    const file = normalize(join(paths.web, decodeURIComponent(c.req.path)));
    if (file.startsWith(paths.web + sep) && existsSync(file) && statSync(file).isFile()) return sendFile(c, file, c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    const index = join(paths.web, 'index.html');
    return existsSync(index) ? c.html(readFileSync(index, 'utf8')) : c.text('The web app is not built yet. Run "npm run build".', 500);
  });

  return { app, sync, voice, phoneCode: gate.code };
}
