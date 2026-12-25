import { home, standIn } from './home.ts';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { DB } from '../src/core/db.ts';
import { createApp } from '../src/server/http.ts';
import { linkers, phoneLink, type Linker } from '../src/server/links.ts';
import { ensureFolders } from '../src/server/paths.ts';
import { openFile } from '../src/server/sqlite.ts';
import type { PhoneInfo } from '../src/shared/schema.ts';

ensureFolders();
const HOST = 'laptop.tail1234.ts.net', IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const program = (more: Partial<Linker> = {}): Linker => ({
  id: 'private', label: 'Private', about: '', phone: '', site: '', public: false, stays: true, find: () => ({ file: 'x', prefix: [] }), open: async () => ({ url: `https://${HOST}`, close: () => {} }), ...more,
});
const until = async (what: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400; i++) { if (await what()) return; await sleep(10); } throw new Error('This never happened.'); };

type Call = { method?: string; json?: unknown; host?: string; headers?: Record<string, string> };
function computer(programs = [program()], db: DB = openFile(':memory:')) {
  const made = createApp({ db, packs: [], phone: { programs, works: async () => true } });
  const call = (path: string, o: Call = {}) => made.app.request(`http://localhost${path}`, { method: o.method ?? (o.json ? 'POST' : 'GET'), body: o.json ? JSON.stringify(o.json) : undefined, headers: { host: o.host ?? 'localhost:4747', 'x-app': '1', ...o.headers } }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
  const info = async (path = '', method = path ? 'POST' : 'GET') => await (await call(`/api/phone${path}`, { method })).json() as PhoneInfo;
  /** From the internet every visitor arrives through a program on this computer. */
  const phone = (path: string, o: Call = {}) => call(path, { ...o, host: o.host ?? HOST, headers: { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-proto': 'https', 'user-agent': IPHONE, ...o.headers } });
  const on = async (id = 'private') => { await info(`/open/${id}`); await until(async () => (await info()).link.state === 'on'); };
  return { ...made, db, call, info, phone, on };
}
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];

test('a phone joins with the QR code, and the code works once', async () => {
  const { info, phone, on } = computer();
  assert.equal((await phone('/api/state')).status, 403, 'no link, no visitors');
  await on();
  assert.equal((await phone('/api/state')).status, 401);
  assert.equal((await phone('/api/state', { host: 'evil.example' })).status, 403);

  const { invite } = await info('/invite'), ticket = invite!.url.match(new RegExp(`^https://${HOST}/#/join/([\\w-]{22})$`))![1];
  const joined = await phone('/api/pair', { json: { ticket } });
  assert.equal(joined.status, 200);
  assert.match(joined.headers.get('set-cookie')!, /^phone=[0-9a-f]{48}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  assert.equal((await phone('/api/state', { headers: { cookie: cookieOf(joined) } })).status, 200);

  assert.equal((await phone('/api/pair', { json: { ticket } })).status, 401, 'a photo of the code is worth nothing');
  assert.equal((await phone('/api/pair', { json: { code: invite!.code } })).status, 401, 'and neither are its six digits');
  assert.equal((await info()).invite, null);
  assert.deepEqual((await info()).devices.map(d => d.name), ['iPhone, Safari']);
});

test('the six digits work too, and guessing them ends the invitation', async () => {
  const { info, phone, on } = computer();
  await on();
  const first = (await info('/invite')).invite!;
  assert.equal((await phone('/api/pair', { json: { code: `${first.code.slice(0, 3)} ${first.code.slice(3)}` } })).status, 200);
  const next = (await info('/invite')).invite!, wrong = next.code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 8; i++) assert.equal((await phone('/api/pair', { json: { code: wrong } })).status, 401);
  assert.equal((await phone('/api/pair', { json: { code: next.code } })).status, 429);
  assert.equal((await info()).invite, null);
});

test('an invitation ends after ten minutes', async t => {
  const { info, phone, on } = computer(), MINUTE = 60_000;
  await on();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const invite = (await info('/invite')).invite!, ticket = invite.url.split('/').at(-1);
  t.mock.timers.tick(9 * MINUTE);
  assert.ok((await info()).invite);
  t.mock.timers.tick(MINUTE + 1);
  for (const json of [{ ticket }, { code: invite.code }]) assert.equal((await phone('/api/pair', { json })).status, 401);
  assert.equal((await info()).invite, null);
});

test('without an invitation nobody joins, not even with an empty code', async () => {
  const { phone, on } = computer();
  await on();
  for (const json of [{ code: '' }, { ticket: '' }, {}, { code: null }]) assert.equal((await phone('/api/pair', { json })).status, 401, JSON.stringify(json));
});

test('the link is controlled at the computer, and a removed device is out at once', async () => {
  const { info, phone, on, db } = computer();
  await on();
  const join = async () => cookieOf(await phone('/api/pair', { json: { code: (await info('/invite')).invite!.code } })), one = await join(), two = await join();
  for (const [path, method] of [['', 'GET'], ['/open/private', 'POST'], ['/close', 'POST'], ['/invite', 'POST'], ['/devices/x', 'DELETE']]) assert.equal((await phone(`/api/phone${path}`, { method, headers: { cookie: one } })).status, 403, path);
  assert.equal((await phone('/api/settings', { method: 'PUT', json: { syncDir: home }, headers: { cookie: one } })).status, 400, 'a phone does not choose folders on the computer');
  assert.ok(!JSON.stringify(db.local.get('devices')).includes(one.slice(6)), 'the computer keeps only a fingerprint of the key');

  await info(`/devices/${(await info()).devices[0].id}`, 'DELETE');
  assert.equal((await phone('/api/state', { headers: { cookie: one } })).status, 401);
  assert.equal((await phone('/api/state', { headers: { cookie: two } })).status, 200);
  assert.equal((await phone('/api/phone/me', { method: 'DELETE', headers: { cookie: two } })).status, 200, 'a device may leave by itself');
  assert.equal((await phone('/api/state', { headers: { cookie: two } })).status, 401);

  await info('/close');
  assert.equal((await phone('/api/state', { headers: { cookie: two } })).status, 403);
});

test('an address that stays comes back with the app, and a public one waits for the learner', async () => {
  const db = openFile(':memory:'), stays = computer([program()], db);
  await stays.on();
  const joined = cookieOf(await stays.phone('/api/pair', { json: { code: (await stays.info('/invite')).invite!.code } })), again = computer([program()], db);
  await again.links.resume();
  assert.equal((await again.info()).link.state, 'on');
  assert.equal((await again.phone('/api/state', { headers: { cookie: joined } })).status, 200, 'and the phone is still connected');
  await again.info('/close');
  const off = computer([program()], db); await off.links.resume();
  assert.equal((await off.info()).link.state, 'off', 'turned off means off');

  const open = computer([program({ id: 'tunnel', public: true, stays: false })]);
  await open.on('tunnel');
  assert.equal(open.db.local.get('link'), null);
});

test('devices of an address that is gone for good disappear from the list', async () => {
  let n = 0;
  const { on, info, phone } = computer([program({ id: 'new', stays: false, public: true, gone: h => h.endsWith('.try.example'), open: async () => ({ url: `https://n${++n}.try.example`, close: () => {} }) })]);
  await on('new');
  assert.equal((await phone('/api/pair', { host: 'n1.try.example', json: { code: (await info('/invite')).invite!.code } })).status, 200);
  assert.equal((await info()).devices.length, 1);
  await on('new');
  assert.equal((await info()).devices.length, 0);
  assert.equal((await phone('/api/state', { host: 'n1.try.example' })).status, 403, 'the old address');
});

test('turning the link off while it still opens leaves nothing open', async () => {
  let ready!: () => void, closed = 0;
  const { info, phone } = computer([program({ open: async () => { await new Promise<void>(r => { ready = r; }); return { url: `https://${HOST}`, close: () => { closed++; } }; } })]);
  assert.equal((await info('/open/private')).link.state, 'starting');
  await until(() => !!ready);
  await info('/close'); ready(); await sleep(20);
  assert.deepEqual([(await info()).link.state, closed], ['off', 1]);
  assert.equal((await phone('/api/state')).status, 403);
});

/* ---------- the real programs, played by stand-ins that print what the real ones print ---------- */

const gate = () => { const seen = { host: '' }; return { seen, link: (host: string) => { seen.host = host; }, forget: () => {} }; };
const started = async (id: string, works = async () => true) => {
  const door = gate(), link = phoneLink({ db: openFile(':memory:'), port: 4999, gate: door, programs: linkers, works });
  await link.open(id);
  return { link, door };
};

test('ngrok: the address comes out of its log, and its end closes the door', async () => {
  const fake = standIn('ngrok', `const fs = require('node:fs'), path = require('node:path');
fs.writeFileSync(path.join(__dirname, 'args'), process.argv.slice(2).join(' '));
console.log('{"lvl":"info","msg":"client session established"}'); console.log('{"lvl":"info","msg":"started tunnel","addr":"http://127.0.0.1:4999","url":"https://calm-owl.ngrok-free.app"}');
setInterval(() => { if (fs.existsSync(path.join(__dirname, 'die'))) { console.error('ERROR:  Your account is limited to 1 simultaneous session.'); process.exit(1); } }, 20);`);
  try {
    const { link, door } = await started('ngrok');
    assert.deepEqual([link.status().state, link.status().url, door.seen.host], ['on', 'https://calm-owl.ngrok-free.app', 'calm-owl.ngrok-free.app']);
    writeFileSync(join(fake.dir, 'die'), '');
    await until(() => link.status().state === 'off');
    assert.deepEqual([link.status().error, link.status().hint, door.seen.host], ['ngrok stopped.', 'Your account is limited to 1 simultaneous session.', '']);
  } finally { fake.remove(); }
});

test('Cloudflare Tunnel: the address counts only when the tunnel is really up', async () => {
  const fake = standIn('cloudflared', `const line = '2026-12-25T10:00:00Z INF ';
console.error(line + '|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |'); console.error(line + '|  https://four-calm-words-here.trycloudflare.com  |');
setTimeout(() => console.error(line + 'Registered tunnel connection connIndex=0 location=gru01 protocol=quic'), 150); setInterval(() => {}, 1000);`);
  try {
    const began = Date.now(), { link } = await started('cloudflare');
    assert.equal(link.status().url, 'https://four-calm-words-here.trycloudflare.com');
    assert.ok(Date.now() - began >= 150);
    await link.close();
    assert.equal(link.status().state, 'off');
  } finally { fake.remove(); }
});

/** Keeps its settings in a file, like the service behind the real one. */
const fakeTailscale = (state: string, first = '{}', enable = '') => standIn('tailscale', `const fs = require('node:fs'), file = require('node:path').join(__dirname, 'serve.json'), args = process.argv.slice(2);
const now = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : ${first}, keep = s => fs.writeFileSync(file, JSON.stringify(s)), port = (args.find(a => a.startsWith('--https=')) || '').slice(8), key = 'laptop.tail1234.ts.net:' + port;
if (args.join(' ') === 'status --json') console.log(JSON.stringify({ BackendState: '${state}', Self: { DNSName: 'laptop.tail1234.ts.net.' } }));
else if (args.join(' ') === 'serve status --json') console.log(JSON.stringify(now()));
else if (args.at(-1) === 'off') { const s = now(); delete s.TCP[port]; delete s.Web[key]; keep(s); }
else if (${JSON.stringify(enable)}) console.log(${JSON.stringify(enable)});
else { const s = now(); s.TCP = { ...s.TCP, [port]: { HTTPS: true } }; s.Web = { ...s.Web, [key]: { Handlers: { '/': { Proxy: args.at(-1) } } } }; keep(s); console.log('Serve started and running in the background.'); }`);

test('Tailscale: opens one address, keeps what others serve, and takes back only its own', async () => {
  const other = '{"TCP":{"443":{"HTTPS":true}},"Web":{"laptop.tail1234.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}}}', fake = fakeTailscale('Running', other);
  try {
    const { link, door } = await started('tailscale');
    assert.deepEqual([link.status().url, door.seen.host], [`https://${HOST}:8443`, HOST], 'port 443 belongs to another app');
    await link.close();
    const { readFileSync } = await import('node:fs');
    assert.deepEqual(JSON.parse(readFileSync(join(fake.dir, 'serve.json'), 'utf8')), JSON.parse(other));
  } finally { fake.remove(); }
  const free = fakeTailscale('Running');
  try { const { link } = await started('tailscale'); assert.equal(link.status().url, `https://${HOST}`); link.end(); assert.ok(existsSync(join(free.dir, 'serve.json')), 'the address waits for the next start'); } finally { free.remove(); }
});

test('Tailscale: signed out, or not allowed yet, says what to do', async () => {
  const out = fakeTailscale('NeedsLogin');
  try { const { link, door } = await started('tailscale'); assert.match(`${link.status().error} ${link.status().hint}`, /not connected.*sign in/); assert.equal(door.seen.host, ''); } finally { out.remove(); }
  const ask = fakeTailscale('Running', '{}', '\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=n123\n');
  try { const { link } = await started('tailscale'); assert.match(`${link.status().error} ${link.status().hint}`, /has not allowed.*https:\/\/login\.tailscale\.com\/f\/serve\?node=n123,/); } finally { ask.remove(); }
});

test('a program that is missing or an address that does not answer is said plainly', async () => {
  const { link } = await started('ngrok');
  assert.equal(link.status().error, 'ngrok is not on this computer.');
  const slow = phoneLink({ db: openFile(':memory:'), port: 1, gate: gate(), programs: [program()], works: async () => false });
  await slow.open('private');
  assert.deepEqual([slow.status().state, slow.status().url], ['on', `https://${HOST}`]);
  assert.match(slow.status().note!, /could not reach the address yet/);
});
