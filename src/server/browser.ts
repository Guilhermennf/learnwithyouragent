// Drives a Chromium browser that is already installed, over its debugging protocol. Nothing to download.
// It runs hidden with an empty throwaway profile: the learner's own browser, tabs and logins are never touched.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBin } from './bin.ts';

const WINDOWS = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'];
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'];
const LINUX = ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'brave-browser', 'chromium', 'chromium-browser'];

export function findBrowser(): string | null {
  const own = process.env.LEARNWITHYOURAGENT_BROWSER;
  if (own) return existsSync(own) ? own : null;
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(r => r !== undefined);
    return WINDOWS.flatMap(p => roots.map(r => join(r, p))).find(f => existsSync(f)) ?? null;
  }
  if (process.platform === 'darwin') return MAC.map(n => `/Applications/${n}.app/Contents/MacOS/${n}`).find(f => existsSync(f)) ?? null;
  return LINUX.map(n => findBin(n)?.file).find(f => f !== undefined) ?? null;
}

export type Page = {
  send: <T = unknown>(method: string, params?: object) => Promise<T>;
  /** Runs an expression in the page and waits for it when it is a promise. */
  evaluate: <T = unknown>(expression: string) => Promise<T>;
  on: (event: string, handler: (params: any) => void) => void;
  close: () => Promise<void>;
};

export async function openPage(url: string, { width, height, args = [] }: { width: number; height: number; args?: string[] }): Promise<Page> {
  const file = findBrowser();
  if (!file) throw new Error('Chrome or Edge was not found on this computer.');
  const profile = mkdtempSync(join(tmpdir(), 'learnwithyouragent-browser-'));
  const child = spawn(file, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${width},${height}`, ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const gone = new Promise<void>(resolve => child.once('exit', () => resolve()));
  let socket: WebSocket | null = null;
  const close = async () => {
    try { socket?.send(JSON.stringify({ id: 0, method: 'Browser.close' })); } catch { /* already closed */ }
    await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]);
    child.kill();
    await Promise.race([gone, new Promise(r => setTimeout(r, 2000))]);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }); } catch { /* Windows may hold a file for a moment; the system cleans its temp folder */ }
  };

  try {
    const endpoint = await new Promise<string>((resolve, reject) => {
      let log = '';
      const timer = setTimeout(() => reject(new Error('The browser did not start.')), 30_000);
      child.stderr!.on('data', d => { log += d; const m = log.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); resolve(m[1]); } });
      child.once('error', reject);
      child.once('exit', () => reject(new Error('The browser closed before it was ready.')));
    });
    const ws = socket = new WebSocket(endpoint);
    await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('The browser refused the connection.')); });

    let nextId = 1;
    const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>(), handlers = new Map<string, ((p: any) => void)[]>();
    ws.onmessage = e => {
      const m = JSON.parse(String(e.data)) as { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message: string } };
      const w = m.id ? waiting.get(m.id) : undefined;
      if (w) { waiting.delete(m.id!); m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result); }
      else if (m.method) for (const h of handlers.get(m.method) ?? []) h(m.params);
    };
    ws.onclose = () => { for (const w of waiting.values()) w.reject(new Error('The browser was closed.')); waiting.clear(); };
    const call = <T>(method: string, params: object = {}, sessionId?: string) => new Promise<T>((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

    const { targetId } = await call<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const send = <T = unknown>(method: string, params?: object) => call<T>(method, params, sessionId);
    const evaluate = async <T = unknown>(expression: string) => {
      const r = await send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    return { send, evaluate, on: (event, handler) => { handlers.set(event, [...handlers.get(event) ?? [], handler]); }, close };
  } catch (e) { await close(); throw e; }
}
