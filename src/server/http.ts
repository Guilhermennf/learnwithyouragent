// The small server on the learner's computer: the shared routes, and what only a computer can do.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { agents, type Adapter } from '../core/agents.ts';
import { appRoutes, body, failed, missing } from '../core/api.ts';
import type { DB } from '../core/db.ts';
import { HintError } from '../core/jobs.ts';
import { t } from '../shared/i18n.ts';
import { setupRequest } from '../shared/request.ts';
import { LOOKS, type Pack, type PhoneInfo } from '../shared/schema.ts';
import { access, secureHeaders } from './access.ts';
import { connections } from './agent/connections.ts';
import { install, programs, signIn } from './agent/programs.ts';
import { findProfiles, readPackage, readProfile } from './anki-files.ts';
import { mcpCommand, type DesktopIcon } from './icon.ts';
import { language } from './language.ts';
import { phoneLink } from './links.ts';
import { HOME, paths } from './paths.ts';
import { recordingFile, recordingsFolder } from './recordings.ts';
import { setupCommand } from './setup.ts';
import { folderSync } from './sync.ts';
import type { Updates } from './update.ts';
import { voiceEngine } from './voice.ts';
import { renderVideo, videoFile, videoInfo, videoTools } from './video.ts';
import { lookup, search } from './youtube.ts';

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

type Options = { db: DB; packs: Pack[]; lan?: boolean; hosts?: string[]; port?: number; /** other ways to reach a phone and to open a window, for tests */ phone?: Pick<Parameters<typeof phoneLink>[0], 'programs' | 'works'>; openWindow?: Parameters<typeof signIn>[3]; /** stand-ins for the internet and for the agents, for tests */ send?: typeof fetch; adapters?: () => Adapter[]; icon?: DesktopIcon; update?: Updates };

export function createApp({ db, packs, lan = false, hosts = [], port = 4747, phone: ways, openWindow, send, adapters, icon, update }: Options) {
  const services = connections(port, { send }), agent = agents(db, adapters ?? (() => [...programs, ...services.adapters()])), voice = voiceEngine(), sync = folderSync(db), gate = access(db, { lan, hosts }), links = phoneLink({ db, port, gate, ...ways });
  for (const p of packs) voice.addPackAudio(p.id);
  const speech = async (text: string, name: string, fallback: string, urgent: boolean) => { const s = await voice.speak(text, name, fallback, urgent); return s && { ...s, url: `/api/voice/audio/${s.key}` }; };

  const { app: routes, topics, jobs, speak, english } = appRoutes(db, packs, {
    on: 'computer', agents: agent, voice: { status: voice.status, speak: speech }, youtube: { lookup, search },
    recordings: { ...recordingsFolder, send: (c, name) => sendFile(c, recordingFile(name)) },
    anki: { profiles: () => findProfiles().map(p => p.name), readProfile: name => readProfile(findProfiles().find(p => p.name === name)!.file), readPackage },
    setup: c => ({ here: gate.here(c), video: videoTools(), lastSync: db.local.get<number>('lastSync'), home: HOME, icon: icon?.there() ?? null, mcp: mcpCommand() }),
    check: (changes, c) => (!changes.syncDir ? null : gate.here(c) ? sync.check(changes.syncDir) : t('Choose the sync folder on the computer.')),
    changed: () => { setTimeout(() => sync.run(), 200); },
  });

  const app = new Hono();
  app.onError(failed);
  app.use(secureHeaders, language, gate.guard);
  app.route('/', routes);
  app.get('/api/setup/request', c => c.json({ text: setupRequest(setupCommand()) }));
  app.post('/api/sync', c => c.json(sync.run() ?? { error: t('Choose a sync folder first.') }));
  /** Some things are only for the person who sits at the computer. */
  const atHome: MiddlewareHandler = async (c, next) => (gate.here(c) ? next() : c.json({ error: t('Do this on the computer where the app runs.') }, 403));

  app.post('/api/icon', atHome, async c => (await icon?.make() ? c.json({ ok: true }) : missing(c)));

  /* ---------- a newer version of the app ---------- */

  app.use('/api/update', atHome);
  app.use('/api/update/*', atHome);
  app.get('/api/update', async c => { await update?.check(); return update ? c.json(update.status()) : missing(c); });
  app.put('/api/update', async c => { update?.daily((await body(c, z.object({ daily: z.boolean() }))).daily); return update ? c.json(update.status()) : missing(c); });
  app.post('/api/update', c => { void update?.start(() => jobs.busy() || !!voice.status().install); return update ? c.json(update.status()) : missing(c); });
  app.post('/api/update/check', async c => { await update?.check(true); return update ? c.json(update.status()) : missing(c); });

  /* ---------- installing a program and signing in to it ---------- */

  let signingIn: { id: string; job: string } | null = null;
  app.post('/api/agents/:id/sign-in', atHome, async c => { // the window opens on this computer
    const wanted = (await agent.list()).find(a => a.id === c.req.param('id') && (a.state !== 'missing' || a.install) && programs.some(p => p.id === a.id));
    if (!wanted) return missing(c);
    const open = signingIn?.id === wanted.id ? jobs.get(signingIn.job) : null; // a second click must not open a second window
    if (open?.status === 'running') return c.json(open);
    const job = wanted.state === 'missing'
      ? jobs.start(t('Installing {program}', { program: wanted.label }), ctx => install(ctx, wanted.id, () => agent.list(true), openWindow), t('A window shows the official installer. This takes a minute or two. Then the sign-in opens, and this page continues by itself.'))
      : jobs.start(t('Sign in to {service}', { service: wanted.label }), ctx => signIn(ctx, wanted.id, () => agent.list(true), openWindow), t('Follow the window that just opened. It may take you to your browser. This page continues by itself.'));
    signingIn = { id: wanted.id, job: job.id };
    return c.json(job);
  });

  /* ---------- connecting an AI ---------- */

  app.use('/api/connect', atHome);
  app.use('/api/connect/*', atHome);
  /** What came out of a sign-in page. The first screen that asks gets to know it, once. */
  let news: { id: string; error?: string; hint?: string } | null = null, home = '/';
  /** Whoever connects something also wants to use it. A model that belongs to another AI must not stay behind. */
  const use = async (id: string) => { db.settings.set({ agent: id, model: '' }); await agent.list(true); };
  app.get('/api/connect', c => { const told = news; news = null; return c.json(told); });
  app.post('/api/connect/:id', async c => {
    const id = c.req.param('id')!, b = await body(c, z.object({ key: z.string().trim().max(500), url: z.string().trim().max(300), /** the screen to come back to */ back: z.string().regex(/^[a-z]{0,20}$/) }).partial());
    const page = b.key || b.url ? null : services.begin(id);
    if (page) { home = `http://${c.req.header('host')}/#/${b.back ?? ''}`; return c.json({ page }); }
    await services.connect(id, b);
    await use(id);
    return c.json({ ok: true });
  });
  app.get('/api/connect/:id/models', async c => c.json(await services.models(c.req.param('id')!)));
  app.delete('/api/connect/:id', async c => {
    const id = c.req.param('id')!;
    await services.disconnect(id);
    if (db.settings.get().agent === id) db.settings.set({ agent: 'auto', model: '' });
    await agent.list(true);
    return c.json({ ok: true });
  });
  // The two sign-in pages send the browser back here. The address holds a code that works once, and only together with a secret of this app.
  for (const [path, id] of [['/auth/callback', 'chatgpt'], ['/auth/openrouter', 'openrouter']]) app.get(path, atHome, async c => {
    try { await services.finish(id, c.req.query()); await use(id); news = { id }; }
    catch (e) { if (!(e instanceof HintError)) console.error(e); news = { id, error: (e as Error).message, hint: e instanceof HintError ? e.hint : undefined }; }
    return c.redirect(home);
  });

  /* ---------- the app on a phone ---------- */

  // A device may leave by itself. Everything else about the link is decided at the computer.
  app.delete('/api/phone/me', c => { const me = gate.deviceOf(c); if (!me) return missing(c); gate.remove(me.id); c.header('Set-Cookie', 'phone=; Path=/; HttpOnly; Max-Age=0'); return c.json({ ok: true }); });
  app.use('/api/phone', atHome);
  app.use('/api/phone/*', atHome);
  const phone = (): PhoneInfo => {
    const link = links.status(), open = link.url ? gate.invited() : null;
    return { programs: links.programs(), link, invite: open && { url: `${link.url}/#/join/${open.ticket}`, code: open.code, until: open.until }, devices: gate.devices() };
  };
  app.get('/api/phone', c => c.json(phone()));
  app.post('/api/phone/open/:program', c => { void links.open(c.req.param('program')!); return c.json(phone()); });
  app.post('/api/phone/close', async c => { await links.close(); return c.json(phone()); });
  app.post('/api/phone/invite', c => { if (links.status().state !== 'on') return c.json({ error: t('Open the link first.') }, 409); gate.invite(); return c.json(phone()); });
  app.delete('/api/phone/devices/:id', c => { gate.remove(c.req.param('id')!); return c.json(phone()); });

  /* ---------- voice ---------- */

  app.get('/api/voice', c => c.json(voice.status()));
  app.post('/api/voice/install', atHome, c => { voice.install(); return c.json(voice.status()); });
  app.delete('/api/voice/install', atHome, c => { voice.cancel(); return c.json(voice.status()); });
  app.get('/api/voice/audio/:key', c => { const s = voice.byKey(c.req.param('key')!); return s ? sendFile(c, s.file, 'private, max-age=31536000, immutable') : missing(c); });
  app.post('/api/voice/transcribe', async c => {
    if (!voice.status().transcribe) return c.json({ error: t('Local transcription is not installed.') }, 409);
    const raw = await c.req.arrayBuffer(); // 16 kHz, 16 bits: half the size matters on a phone
    if (raw.byteLength > 16_000 * 2 * 600) return c.json({ error: t('Recordings can be at most ten minutes long.') }, 413);
    return c.json(await voice.transcribe(Float32Array.from(new Int16Array(raw, 0, raw.byteLength >> 1), v => v / 32768), english()));
  });

  /* ---------- lesson videos ---------- */

  const lookOf = (c: Context) => LOOKS.find(l => l === c.req.query('look')) ?? 'text';
  app.post('/api/topics/:id/video', c => {
    const topic = topics.get(c.req.param('id')!);
    if (!topic?.lesson) return missing(c);
    if (!english()) return c.json({ error: t('Videos need the natural voice, and it only speaks English for now.') }, 409);
    const { lesson } = topic, look = lookOf(c);
    return c.json(jobs.start(t('Making the video "{title}"', { title: topic.title }), async ctx => {
      const sound = [];
      for (const s of lesson.scenes) sound.push(await voice.speak(s.say, db.settings.get().voice, topics.pack()?.voice ?? 'af_heart'));
      return renderVideo({ topicId: topic.id, title: topic.title, lesson, look, sound, base: `http://127.0.0.1:${port}`, signal: ctx.signal, progress: p => ctx.agent(p) });
    }));
  });
  app.get('/api/topics/:id/video/info', c => c.json(videoInfo(c.req.param('id')!, lookOf(c))));
  app.get('/api/topics/:id/video', c => { const f = videoFile(c.req.param('id')!, lookOf(c)); return f && existsSync(f) ? sendFile(c, f) : missing(c); });
  app.get('/api/topics/:id/scenes', async c => {
    const lesson = topics.get(c.req.param('id')!)?.lesson;
    if (!lesson) return missing(c);
    const sound = await Promise.all(lesson.scenes.map(s => speak(s.say)));
    return c.json({ lesson, marks: sound.map(s => s?.marks ?? null) });
  });

  app.all('/api/*', missing);

  /* ---------- the web app ---------- */

  app.get('*', c => {
    const file = normalize(join(paths.web, decodeURIComponent(c.req.path)));
    if (file.startsWith(paths.web + sep) && existsSync(file) && statSync(file).isFile()) return sendFile(c, file, c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    const index = join(paths.web, 'index.html');
    return existsSync(index) ? c.html(readFileSync(index, 'utf8')) : c.text('The web app is not built yet. Run "npm run build".', 500);
  });

  return { app, sync, voice, links, phoneCode: gate.code };
}
