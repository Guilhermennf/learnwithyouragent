// Who may talk to the app. By default only this computer. A phone joins with the QR code or the six digits that the
// learner opens on the computer. After that it holds a key of its own, so every device can be removed alone.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { uid, type DB } from '../core/db.ts';
import { t } from '../shared/i18n.ts';

type Device = { id: string; name: string; /** a fingerprint of its key, so this list opens nothing by itself */ print: string; host: string; addedAt: number; seenAt: number };
type Invite = { ticket: string; code: string; until: number };

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']), MINUTE = 60_000, TRIES = 8;
const loopback = (ip: string) => ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.');
/** A program on this computer that passes visitors on makes all of them look local. The headers it adds give them away. */
const proxied = (c: Context) => ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'cf-connecting-ip', 'tailscale-user-login'].some(h => c.req.header(h));
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fingerprint = (key: string) => createHash('sha256').update(key).digest('hex');
const sixDigits = () => String(randomInt(1_000_000)).padStart(6, '0');

const deviceName = (agent: string) => {
  const kind = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? (/Mobile/.test(agent) ? t('Android phone') : t('Android tablet')) : /Macintosh/.test(agent) ? 'Mac' : /Windows/.test(agent) ? t('Windows computer') : /Linux/.test(agent) ? t('Linux computer') : t('Device');
  const browser = /Edg(A|iOS)?\//.test(agent) ? 'Edge' : /SamsungBrowser\//.test(agent) ? 'Samsung Internet' : /(CriOS|Chrome)\//.test(agent) ? 'Chrome' : /(FxiOS|Firefox)\//.test(agent) ? 'Firefox' : /Safari\//.test(agent) ? 'Safari' : '';
  return browser ? `${kind}, ${browser}` : kind;
};

export function access(db: DB, options: { lan: boolean; hosts: string[] }) {
  const named = new Set(options.hosts);
  let linked = '', invite: Invite | null = null, tries = 0, pause = 0;
  /** With --lan or --host the code is printed in the terminal and works for as long as the app runs. */
  let standing = options.lan ? sixDigits() : '';
  let devices = db.local.get<Device[]>('devices') ?? [];
  const keep = (list: Device[]) => { devices = list; db.local.set('devices', list); };

  const hostOf = (c: Context) => (c.req.header('host') ?? '').replace(/:\d+$/, '').toLowerCase();
  /** The person is sitting at the computer the app runs on. */
  const here = (c: Context) => LOCAL.has(hostOf(c)) && loopback(remote(c)) && !proxied(c);
  const deviceOf = (c: Context) => { const key = (c.req.header('cookie') ?? '').match(/(?:^|;\s*)phone=([0-9a-f]{48})/)?.[1], print = key && fingerprint(key); return devices.find(d => d.print === print); };
  const invited = () => (invite && Date.now() < invite.until ? invite : invite = null);

  const join = async (c: Context) => {
    if (Date.now() < pause) return c.json({ error: t('Too many wrong codes.'), hint: t('Wait five minutes, then try again.') }, 429);
    const body = await c.req.json().catch(() => null) as { code?: unknown; ticket?: unknown } | null, ticket = String(body?.ticket ?? ''), code = String(body?.code ?? '').replace(/\D/g, ''), open = invited();
    const welcome = !!open && (ticket ? same(ticket, open.ticket) : same(code, open.code));
    if (!welcome && ticket) return c.json({ error: t('This QR code is too old, or it was used already.'), hint: t('Show a new one on the computer.') }, 401);
    if (!welcome && !(standing && same(code, standing))) {
      if (++tries >= TRIES) {
        tries = 0; pause = Date.now() + 5 * MINUTE; invite = null;
        if (standing) { standing = sixDigits(); console.log(`New phone code: ${standing}`); }
      }
      return c.json({ error: t('That code is not right.'), hint: t('Look at the code on the computer again.') }, 401);
    }
    tries = 0;
    if (welcome) invite = null; // it works once
    const key = randomBytes(24).toString('hex'), host = hostOf(c), secure = host === linked || c.req.header('x-forwarded-proto') === 'https';
    keep([...devices, { id: uid(), name: deviceName(c.req.header('user-agent') ?? ''), print: fingerprint(key), host, addedAt: Date.now(), seenAt: Date.now() }]);
    c.header('Set-Cookie', `phone=${key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? '; Secure' : ''}`);
    return c.json({ ok: true });
  };

  const guard: MiddlewareHandler = async (c, next) => {
    // A foreign Host header means another website is pointing its own name at this computer (DNS rebinding).
    const host = hostOf(c);
    if (!LOCAL.has(host) && !(options.lan && named.has(host)) && !(linked && host === linked)) return c.text('This address may not open the app.', 403);
    // Other websites cannot send this header without permission we never give, so they cannot change anything.
    const reading = c.req.method === 'GET' || c.req.method === 'HEAD';
    if (!reading && c.req.header('x-app') !== '1') return c.text('Missing app header.', 403);

    if (here(c)) return next();
    if (!options.lan && !linked) return c.text('The app only answers this computer. To use your phone, open Settings there.', 403);
    if (c.req.path === '/api/pair' && c.req.method === 'POST') return join(c);
    const device = deviceOf(c);
    if (device) {
      if (Date.now() - device.seenAt > MINUTE) { device.seenAt = Date.now(); keep(devices); }
      return next();
    }
    return c.req.path.startsWith('/api/') ? c.json({ error: 'pair' }, 401) : next(); // the page itself holds no learner data and shows the code form
  };

  return {
    guard, here, deviceOf, code: () => standing,
    /** The name under which the phone link answers. An empty name closes it. */
    link: (host: string) => { linked = host.toLowerCase(); invite = null; },
    invited, invite: () => (invite = { ticket: randomBytes(16).toString('base64url'), code: sixDigits(), until: Date.now() + 10 * MINUTE }),
    devices: () => devices.map(({ id, name, addedAt, seenAt }) => ({ id, name, addedAt, seenAt })),
    remove: (id: string) => keep(devices.filter(d => d.id !== id)),
    /** Keys belong to one address. When an address is gone for good, they open nothing any more. */
    forget: (gone: (host: string) => boolean) => { if (devices.some(d => gone(d.host))) keep(devices.filter(d => !gone(d.host))); },
  };
}
export type Gate = ReturnType<typeof access>;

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
