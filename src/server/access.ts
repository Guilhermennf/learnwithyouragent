// Who may talk to the app. By default only this computer. With --lan (or --host, for a proxy such as
// Tailscale) a phone can join after typing the code shown in the terminal once.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { DB } from '../core/db.ts';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const loopback = (ip: string) => ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.');
/** A proxy on this computer makes every visitor look local. The headers it adds give them away. */
const proxied = (c: Context) => ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'tailscale-user-login'].some(h => c.req.header(h));
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function access(db: DB, options: { lan: boolean; hosts: string[] }) {
  let token = db.local.get<string>('phoneToken');
  if (!token) db.local.set('phoneToken', token = randomBytes(24).toString('hex'));
  let code = String(randomInt(1_000_000)).padStart(6, '0'), tries = 0, pause = 0;
  const allowed = new Set(options.hosts);

  const hostOf = (c: Context) => (c.req.header('host') ?? '').replace(/:\d+$/, '').toLowerCase();
  /** The person is sitting at the computer the app runs on. */
  const here = (c: Context) => LOCAL.has(hostOf(c)) && loopback(remote(c)) && !proxied(c);

  const guard: MiddlewareHandler = async (c, next) => {
    // A foreign Host header means another website is pointing its own name at this computer (DNS rebinding).
    const host = hostOf(c);
    if (!LOCAL.has(host) && !(options.lan && allowed.has(host))) return c.text('This address may not open the app.', 403);
    // Other websites cannot send this header without permission we never give, so they cannot change anything.
    const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
    if (!reading && c.req.header('x-app') !== '1') return c.text('Missing app header.', 403);

    if (here(c)) return next();
    if (!options.lan) return c.text('The app only answers this computer. Start it with --lan to use your phone.', 403);
    if (c.req.path === '/api/pair' && c.req.method === 'POST') {
      if (Date.now() < pause) return c.json({ error: 'Too many tries. Wait five minutes.' }, 429);
      const body = await c.req.json().catch(() => null) as { code?: unknown } | null;
      const sent = String(body?.code ?? '').replace(/\D/g, '');
      if (!same(sent, code)) {
        if (++tries >= 8) { tries = 0; pause = Date.now() + 300_000; code = String(randomInt(1_000_000)).padStart(6, '0'); console.log(`New phone code: ${code}`); }
        return c.json({ error: 'That code is not right.' }, 401);
      }
      tries = 0;
      c.header('Set-Cookie', `phone=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`);
      return c.json({ ok: true });
    }
    const cookie = (c.req.header('cookie') ?? '').match(/(?:^|;\s*)phone=([0-9a-f]+)/)?.[1] ?? '';
    if (same(cookie, token!)) return next();
    return c.req.path.startsWith('/api/') ? c.json({ error: 'pair' }, 401) : next(); // the page itself holds no learner data and shows the code form
  };
  return { guard, here, code: () => code };
}

const remote = (c: Context) => (c.env as { incoming?: { socket: { remoteAddress?: string } } } | undefined)?.incoming?.socket.remoteAddress ?? '127.0.0.1';

/** The page may load nothing from other sites, except the YouTube player and its thumbnails. */
export const secureHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin'); // YouTube refuses to play without a referrer
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
  c.header('X-Frame-Options', 'DENY');
  c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://i.ytimg.com; media-src 'self' blob:; connect-src 'self' blob:; font-src 'self'; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
};
