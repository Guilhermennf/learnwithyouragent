#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from '@hono/node-server';
import { direction, t } from '../shared/i18n.ts';
import { desktopIcon } from './icon.ts';
import { ofComputer, useLanguage } from './language.ts';
import { address, openBrowser, running } from './open.ts';
import { ensureFolders, HOME, mayWrite, paths, ROOT } from './paths.ts';

if (Number(process.versions.node.split('.')[0]) < 24) { console.error(`Learn With Your Agent needs Node.js 24 or newer. This is version ${process.versions.node}.\nIt is free: https://nodejs.org/en/download`); process.exit(1); }

// node:sqlite still announces itself as experimental on every start. Nobody who learns a language needs to read that,
// so the warning is filtered first and the database is only loaded after it.
process.removeAllListeners('warning');
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
const lessons = async () => (await import('./packs.ts')).loadPacks();
const data = async () => ({ db: (await import('./sqlite.ts')).openFile(paths.db), packs: await lessons() });

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { port: { type: 'string', default: process.env.PORT ?? '4747' }, lan: { type: 'boolean', default: false }, host: { type: 'string', multiple: true, default: [] }, 'no-open': { type: 'boolean', default: false }, /** scripts/start.js holds the window, and can start the app again */ inside: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
});
const [command = 'start', ...words] = positionals, /** what a double-click opens */ usual = values.port === '4747' && !process.env.LEARNWITHYOURAGENT_HOME;
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

const HELP = `Learn With Your Agent ${version}

  learnwithyouragent          start the app and open it in the browser
  learnwithyouragent setup    let your own AI ask the first questions. It explains to the AI what to do
  learnwithyouragent voice    install the natural voice and offline transcription (also a button in Settings)
  learnwithyouragent mcp      let your agent use the app over MCP (started by the agent, not by hand)

  --port 4747                 use another port
  --lan                       also answer phones on your network, after they type a code
  --host name                 also answer to this name through a proxy, for example a Tailscale name
  --no-open                   do not open the browser

Your data: ${HOME}`;

if (direction(ofComputer()) === 'ltr') useLanguage(ofComputer()); // a terminal cannot write from right to left
if (!values.help && command !== 'setup') ensureFolders();
if (values.help) console.log(HELP);
else if (command === 'start') await start();
else if (command === 'setup') {
  const { sandboxed, setup } = await import('./setup.ts');
  const from = !sandboxed() && mayWrite() ? await data() : { db: null, packs: await lessons() };
  if (!await setup(from, { file: words.at(-1), port: Number(values.port), usual, open: !values['no-open'], icon: usual && from.db ? desktopIcon(from.db) : undefined })) process.exitCode = 1;
}
else if (command === 'voice') await voice();
else if (command === 'try') await tryOut();
else if (command === 'mcp') { const { db, packs } = await data(); await (await import('./mcp.ts')).serveMcp(db, packs, version); }
else { console.error(`Unknown command "${command}".\n\n${HELP}`); process.exitCode = 1; }

async function voice() {
  const { installVoice } = await import('./voice.ts'), live = process.stdout.isTTY;
  let last = '';
  try {
    await installVoice((step, part) => { if (live) process.stdout.write(`\r${`${t(step)}... ${Math.round(part * 100)}%`.padEnd(60)}`); else if (step !== last) console.log(`${t(step)}...`); last = step; });
    console.log(`${live ? '\n' : ''}${t('Done. The app can use it right away.')}`);
  } catch (e) { console.error(`${live ? '\n' : ''}${(e as Error).message}\n${(e as { hint?: string }).hint ?? ''}`); process.exitCode = 1; }
}

/** The update button of an older version runs this with a copy of the data. Only when it says the number of this version and ends well does this version get the real data. */
async function tryOut() {
  const { createApp } = await import('./http.ts'), { app } = createApp(await data());
  const asked = await Promise.all(['', 'api/topics', 'api/cards'].map(path => app.request(`http://localhost/${path}`, { headers: { host: 'localhost' } }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } })));
  if (asked.every(a => a.ok)) console.log(version);
  process.exit(asked.every(a => a.ok) ? 0 : 1);
}

async function start() {
  const { createApp } = await import('./http.ts'), { AGAIN, updates } = await import('./update.ts');
  const port = Number(values.port), ips = Object.values(networkInterfaces()).flat().filter(n => n?.family === 'IPv4' && !n.internal).map(n => n!.address);
  const names = values.host.map(h => h.toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '')), phones = [...(values.lan ? ips.map(ip => `http://${ip}:${port}`) : []), ...names.map(n => `https://${n}`)];
  const all = await data(), icon = usual ? desktopIcon(all.db) : undefined;
  const end = (code: number) => { voice.stop(); links.end(); process.exit(code); }, update = updates({ db: all.db, version, again: values.inside ? () => end(AGAIN) : undefined });
  const { app, sync, phoneCode, voice, links } = createApp({ ...all, icon, update, lan: phones.length > 0, hosts: [...(values.lan ? ips : []), ...names], port });
  const url = address(port);
  const server = serve({ fetch: app.fetch, port, hostname: values.lan ? '0.0.0.0' : '127.0.0.1' }, () => {
    console.log(t('Learn With Your Agent is running at {address}', { address: url }));
    if (phones.length) console.log(`On your phone: ${phones.join('  or  ')}\nPhone code: ${phoneCode()}`);
    void links.resume();
    void icon?.follow().catch(() => {});
    update.tidy();
    if (!values['no-open']) openBrowser(url);
    console.log(t('Keep this window open while you learn. Close it to stop the app.'));
  });
  server.on('error', async (e: NodeJS.ErrnoException) => {
    // Opening the start file twice is normal. The second time only brings the page back.
    const twice = e.code === 'EADDRINUSE' && await running(port);
    if (twice) { console.log(t('The app is already running at {address}', { address: url })); if (!values['no-open']) openBrowser(url); }
    else console.error(e.code === 'EADDRINUSE' ? t('Another program uses port {port}. Pick another one, for example --port {other}.', { port, other: port + 1 }) : e.message);
    process.exit(twice ? 0 : 1);
  });
  const tick = () => { try { sync.run(); } catch (e) { console.error(`Sync: ${(e as Error).message}`); } };
  tick();
  setInterval(tick, 5 * 60_000).unref();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => end(0));
}
