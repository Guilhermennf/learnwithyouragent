#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from '@hono/node-server';
import { direction, t } from '../shared/i18n.ts';
import { ofComputer, useLanguage } from './language.ts';
import { ensureFolders, HOME, paths, ROOT } from './paths.ts';

if (Number(process.versions.node.split('.')[0]) < 24) { console.error(`Learn With Your Agent needs Node.js 24 or newer. This is version ${process.versions.node}.\nIt is free: https://nodejs.org/en/download`); process.exit(1); }

// node:sqlite still announces itself as experimental on every start. Nobody who learns a language needs to read that,
// so the warning is filtered first and the database is only loaded after it.
process.removeAllListeners('warning');
process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.warn(w); });
const data = async () => { const { openFile } = await import('./sqlite.ts'), { loadPacks } = await import('./packs.ts'); return { db: openFile(paths.db), packs: loadPacks() }; };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { port: { type: 'string', default: process.env.PORT ?? '4747' }, lan: { type: 'boolean', default: false }, host: { type: 'string', multiple: true, default: [] }, 'no-open': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
});
const command = positionals[0] ?? 'start';
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

const HELP = `Learn With Your Agent ${version}

  learnwithyouragent          start the app and open it in the browser
  learnwithyouragent voice    install the natural voice and offline transcription (also a button in Settings)
  learnwithyouragent mcp      let your agent use the app over MCP (started by the agent, not by hand)

  --port 4747                 use another port
  --lan                       also answer phones on your network, after they type a code
  --host name                 also answer to this name through a proxy, for example a Tailscale name
  --no-open                   do not open the browser

Your data: ${HOME}`;

if (direction(ofComputer()) === 'ltr') useLanguage(ofComputer()); // a terminal cannot write from right to left
if (!values.help) ensureFolders();
if (values.help) console.log(HELP);
else if (command === 'start') await start();
else if (command === 'voice') await voice();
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

async function start() {
  const { createApp } = await import('./http.ts');
  const port = Number(values.port), ips = Object.values(networkInterfaces()).flat().filter(n => n?.family === 'IPv4' && !n.internal).map(n => n!.address);
  const names = values.host.map(h => h.toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '')), phones = [...(values.lan ? ips.map(ip => `http://${ip}:${port}`) : []), ...names.map(n => `https://${n}`)];
  const { app, sync, phoneCode, voice, links } = createApp({ ...await data(), lan: phones.length > 0, hosts: [...(values.lan ? ips : []), ...names], port });
  const url = `http://localhost:${port}`;
  const server = serve({ fetch: app.fetch, port, hostname: values.lan ? '0.0.0.0' : '127.0.0.1' }, () => {
    console.log(t('Learn With Your Agent is running at {address}', { address: url }));
    if (phones.length) console.log(`On your phone: ${phones.join('  or  ')}\nPhone code: ${phoneCode()}`);
    void links.resume();
    if (!values['no-open']) openBrowser(url);
    console.log(t('Keep this window open while you learn. Close it to stop the app.'));
  });
  server.on('error', async (e: NodeJS.ErrnoException) => {
    // Opening the start file twice is normal. The second time only brings the page back.
    const twice = e.code === 'EADDRINUSE' && await fetch(`${url}/app.webmanifest`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).then((m: { name?: string }) => m.name === 'Learn With Your Agent', () => false);
    if (twice) { console.log(t('The app is already running at {address}', { address: url })); if (!values['no-open']) openBrowser(url); }
    else console.error(e.code === 'EADDRINUSE' ? t('Another program uses port {port}. Pick another one, for example --port {other}.', { port, other: port + 1 }) : e.message);
    process.exit(twice ? 0 : 1);
  });
  const tick = () => { try { sync.run(); } catch (e) { console.error(`Sync: ${(e as Error).message}`); } };
  tick();
  setInterval(tick, 5 * 60_000).unref();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { voice.stop(); links.end(); process.exit(0); });
}

function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
