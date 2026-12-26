// An address that a phone can open. The app uses a program the learner already has on this computer and never installs one.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import type { DB } from '../core/db.ts';
import { HintError } from '../core/jobs.ts';
import { later, t } from '../shared/i18n.ts';
import type { LinkProgram, PhoneLink } from '../shared/schema.ts';
import type { Gate } from './access.ts';
import { findBin, type Bin } from './bin.ts';

type Tell = (note: string, allow?: string) => void;
type Opened = { url: string; close: () => unknown; /** the program ended by itself, and this is what it said last */ ended?: Promise<string> };
/** `about` and `phone` go through t() where they are shown. */
export type Linker = Omit<LinkProgram, 'found'> & { find: () => Bin | null; open: (bin: Bin, port: number, tell: Tell, signal: AbortSignal) => Promise<Opened>; /** the program keeps the address, also while the app is closed */ stays: boolean; /** addresses that never come back */ gone?: (host: string) => boolean };

/** Starts a program and reads everything it says. */
function run(bin: Bin, args: string[], onText: (said: string) => void = () => {}, signal?: AbortSignal) {
  // The Mac app of Tailscale is also its command line. This variable tells it which of the two to be.
  const child = spawn(bin.file, [...bin.prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, TAILSCALE_BE_CLI: '1' } }), stop = () => { child.kill(); };
  let out = '', said = '';
  child.stdout.on('data', d => { out = (out + d).slice(-200_000); said = (said + d).slice(-20_000); onText(said); });
  child.stderr.on('data', d => { said = (said + d).slice(-20_000); onText(said); });
  signal?.addEventListener('abort', stop, { once: true });
  const ended = new Promise<{ code: number | null; out: string; said: string }>(resolve => {
    child.on('error', e => resolve({ code: -1, out, said: e.message }));
    child.on('close', code => { signal?.removeEventListener('abort', stop); resolve({ code, out, said }); });
  });
  return { ended, stop };
}
const lastWords = (said: string) => said.trim().split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' ').slice(0, 300);

/** A program that keeps a tunnel open for as long as it runs. */
function tunnel(label: string, bin: Bin, args: string[], address: (said: string) => string | undefined | false, why: (said: string) => string, signal: AbortSignal) {
  return new Promise<Opened>((resolve, reject) => {
    const p = run(bin, args, said => { const url = address(said); if (url) { clearTimeout(late); resolve({ url, close: p.stop, ended }); } }, signal);
    const ended = p.ended.then(r => why(r.said) || lastWords(r.said));
    const late = setTimeout(() => { p.stop(); reject(new HintError(t('{program} gave no address.', { program: label }), t('Check your internet connection, then try again.'))); }, 45_000);
    void ended.then(reason => { clearTimeout(late); reject(new HintError(t('{program} stopped.', { program: label }), reason)); });
  });
}

type Served = { TCP?: Record<string, unknown>; Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }> };

const tailscale: Linker = {
  id: 'tailscale', label: 'Tailscale', public: false, stays: true, site: 'https://tailscale.com/download',
  about: later('Private, and the address stays the same. Free for personal use.'), phone: later('Your phone needs the Tailscale app too, turned on, with the same account.'),
  find: () => findBin('tailscale') ?? known('C:\\Program Files\\Tailscale\\tailscale.exe', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'),
  open: async (bin, port, tell, signal) => {
    const read = async <T>(...args: string[]) => { try { return JSON.parse((await run(bin, args, undefined, signal).ended).out) as T; } catch { return null; } };
    const status = await read<{ BackendState?: string; Self?: { DNSName?: string } }>('status', '--json');
    if (status?.BackendState !== 'Running') throw new HintError(t('Tailscale is not connected.'), t('Open Tailscale on this computer and sign in. Then try again.'));
    const name = (status.Self?.DNSName ?? '').replace(/\.$/, ''), target = `http://127.0.0.1:${port}`;
    if (!name) throw new HintError(t('Tailscale gave this computer no name.'), t('Turn on MagicDNS in your Tailscale settings. Then try again.'));
    const handlers = (s: Served | null, p: number) => Object.values(s?.Web?.[`${name}:${p}`]?.Handlers ?? {}), ours = (s: Served | null, p: number) => handlers(s, p).length > 0 && handlers(s, p).every(h => h.Proxy === target);
    // Another app may already answer on the usual port of this name. Then it keeps that port.
    const before = await read<Served>('serve', 'status', '--json'), https = [443, 8443, 10443].find(p => !before?.TCP?.[p] || ours(before, p));
    if (!https) throw new HintError(t('Tailscale already uses its ports for other apps.'), t('Type "{command}" in a terminal to see them.', { command: 'tailscale serve status' }));
    let allow: string | undefined;
    const { said } = await run(bin, ['serve', '--bg', `--https=${https}`, target], text => {
      allow = text.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
      if (allow) tell(t('Tailscale asks you once if this computer may have a secure address. Allow it on its page. Then this continues by itself.'), allow);
    }, signal).ended;
    // It can end without a problem and without an address, so the result counts and not the exit code.
    if (!ours(await read<Served>('serve', 'status', '--json'), https)) throw new HintError(allow ? t('Tailscale has not allowed the address yet.') : t('Tailscale did not open the address.'), allow ? t('Allow it at {address}, then try again.', { address: allow }) : lastWords(said));
    return { url: `https://${name}${https === 443 ? '' : `:${https}`}`, close: () => run(bin, ['serve', `--https=${https}`, 'off']).ended };
  },
};

const cloudflare: Linker = {
  id: 'cloudflare', label: 'Cloudflare Tunnel', public: true, stays: false, site: 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/',
  about: later('No account needed. The address is new every time, so your phone connects again each time.'), phone: '',
  find: () => findBin('cloudflared') ?? known('C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'),
  // The address is printed before it works. The second line says that it does.
  open: (bin, port, _, signal) => tunnel('Cloudflare Tunnel', bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], said => /Registered tunnel connection/.test(said) && said.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0], said => said.match(/ERR (.+)/)?.[1]?.slice(0, 300) ?? '', signal),
  gone: host => host.endsWith('.trycloudflare.com'),
};

const ngrok: Linker = {
  id: 'ngrok', label: 'ngrok', public: true, stays: false, site: 'https://ngrok.com/download',
  about: later('Needs a free account. The address is new every time, and it can contain the IP address of your internet connection.'), phone: later('Your phone first shows a page of ngrok. Press "Visit Site" there.'),
  find: () => findBin('ngrok'),
  // Its own recorder of requests stays off: they carry your voice.
  open: (bin, port, _, signal) => tunnel('ngrok', bin, ['http', `http://127.0.0.1:${port}`, '--inspect=false', '--log', 'stdout', '--log-format', 'json'], said => said.match(/"url":"(https:\/\/[^"]+)"/)?.[1], said => said.match(/ERROR:\s+(.+)/)?.[1]?.slice(0, 300) ?? '', signal),
  gone: host => /\.ngrok(-free)?\.(app|dev|io)$/.test(host),
};

const known = (...files: string[]): Bin | null => { const file = files.find(f => existsSync(f)); return file ? { file, prefix: [] } : null; };
export const linkers = [tailscale, cloudflare, ngrok];

/** Opens the app through its new address, as the phone will. "Who are you?" is the right answer. */
async function answers(url: string, signal: AbortSignal) {
  for (const until = Date.now() + 25_000; Date.now() < until && !signal.aborted;) {
    const r = await fetch(`${url}/api/state`, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) }).catch(() => null);
    if (r?.status === 401) return true;
    await sleep(1200);
  }
  return false;
}

export function phoneLink({ db, port, gate, programs = linkers, works = answers }: { db: DB; port: number; gate: Pick<Gate, 'link' | 'forget'>; programs?: Linker[]; works?: typeof answers }) {
  type Turn = { abort: AbortController; opened?: Opened; stays: boolean };
  let link: PhoneLink = { state: 'off' }, turn: Turn | null = null;

  /** Closes the door at once. The program may need a moment longer. */
  const stop = () => { const was = turn; turn = null; gate.link(''); link = { state: 'off' }; was?.abort.abort(); return Promise.resolve(was?.opened?.close()); };
  const close = async () => { db.local.set('link', null); await stop(); };

  const open = async (id: string) => {
    const stopped = stop(), program = programs.find(p => p.id === id), bin = program?.find();
    if (!program || !bin) { link = { state: 'off', program: id, error: t('{program} is not installed.', { program: program?.label ?? id }), hint: t('Install it, then try again.') }; return; }
    const mine: Turn = turn = { abort: new AbortController(), stays: program.stays };
    const say = (next: PhoneLink) => { if (turn === mine) link = next; };
    const over = (error: string, hint?: string) => { if (turn !== mine) return; turn = null; gate.link(''); link = { state: 'off', program: id, error, hint }; };
    say({ state: 'starting', program: id, note: t('{program} is making an address...', { program: program.label }) });
    try {
      await stopped;
      const opened = await program.open(bin, port, (note, allow) => say({ state: 'starting', program: id, note, allow }), mine.abort.signal);
      if (turn !== mine) return void await opened.close();
      mine.opened = opened;
      const { hostname } = new URL(opened.url);
      if (program.gone) gate.forget(host => host !== hostname && program.gone!(host));
      gate.link(hostname);
      void opened.ended?.then(why => over(t('{program} stopped.', { program: program.label }), why));
      say({ state: 'starting', program: id, note: t('Checking that the address works...') });
      const fine = await works(opened.url, mine.abort.signal);
      say({ state: 'on', program: id, url: opened.url, note: fine ? undefined : t('This computer could not reach the address yet. It may need another minute.') });
      if (turn === mine) db.local.set('link', mine.stays ? id : null);
    } catch (e) { over((e as Error).message, (e as HintError).hint); }
  };

  /** An address that stays the same comes back with the app. After the computer starts, its program may need a moment. */
  const resume = async () => {
    for (let i = 0; i < 10; i++) {
      const id = db.local.get<string>('link');
      if (!id || turn || link.state !== 'off') return;
      await open(id);
      if (turn) return;
      await sleep(30_000, undefined, { ref: false });
    }
  };

  return {
    open, close, resume, status: () => link,
    /** When the app ends: tunnels end with it, an address that stays the same waits for the next start. */
    end: () => { if (turn && !turn.stays) { turn.abort.abort(); void turn.opened?.close(); } },
    programs: (): LinkProgram[] => programs.map(p => ({ id: p.id, label: p.label, about: t(p.about), phone: p.phone && t(p.phone), site: p.site, public: p.public, found: !!p.find() })),
  };
}
