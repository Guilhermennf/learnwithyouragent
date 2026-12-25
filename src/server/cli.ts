#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from '@hono/node-server';
import { ensureFolders, HOME, paths, ROOT } from './paths.ts';

// node:sqlite still announces itself as experimental on every start. Nobody learning English needs to read that,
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
  learnwithyouragent voice    install the natural voice and offline transcription (optional)
  learnwithyouragent mcp      let your agent use the app over MCP (started by the agent, not by hand)

  --port 4747                 use another port
  --lan                       also answer phones on your network, after they type a code
  --host name                 also answer to this name through a proxy, for example a Tailscale name
  --no-open                   do not open the browser

Your data: ${HOME}`;

if (!values.help) ensureFolders();
if (values.help) console.log(HELP);
else if (command === 'start') await start();
else if (command === 'voice') await (await import('./voice.ts')).installVoice(console.log).catch((e: Error) => { console.error(e.message); process.exitCode = 1; });
else if (command === 'mcp') { const { db, packs } = await data(); await (await import('./mcp.ts')).serveMcp(db, packs, version); }
else { console.error(`Unknown command "${command}".\n\n${HELP}`); process.exitCode = 1; }

async function start() {
  const { createApp } = await import('./http.ts');
  const port = Number(values.port), ips = Object.values(networkInterfaces()).flat().filter(n => n?.family === 'IPv4' && !n.internal).map(n => n!.address);
  const names = values.host.map(h => h.toLowerCase().replace(/^https?:\/\//, '').replace(/[:/].*$/, '')), phones = [...(values.lan ? ips.map(ip => `http://${ip}:${port}`) : []), ...names.map(n => `https://${n}`)];
  const { app, sync, phoneCode, voice, links } = createApp({ ...await data(), lan: phones.length > 0, hosts: [...(values.lan ? ips : []), ...names], port });
  const url = `http://localhost:${port}`;
  const server = serve({ fetch: app.fetch, port, hostname: values.lan ? '0.0.0.0' : '127.0.0.1' }, () => {
    console.log(`Learn With Your Agent is running at ${url}`);
    if (phones.length) console.log(`On your phone: ${phones.join('  or  ')}\nPhone code: ${phoneCode()}`);
    void links.resume();
    if (!values['no-open']) openBrowser(url);
  });
  server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. The app may already be running at ${url}. Use --port to pick another one.` : e.message);
    process.exit(1);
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
