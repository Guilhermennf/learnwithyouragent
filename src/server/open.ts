// The page of the app on this computer, for the commands that have to find it or show it.
import { spawn } from 'node:child_process';
import { get } from 'node:http';

export const address = (port: number) => `http://localhost:${port}`;

/** Whether this app answers there, and not some other program. Without fetch(), because on Windows Node.js can crash when a command ends right after one. */
export const running = (port: number) => new Promise<boolean>(done => {
  const no = () => done(false);
  const asked = get(`${address(port)}/app.webmanifest`, { agent: false, timeout: 3000 }, answer => {
    let text = '';
    answer.setEncoding('utf8').on('data', d => { text += d; }).on('error', no).on('end', () => { try { done(JSON.parse(text).name === 'Learn With Your Agent'); } catch { no(); } });
  }).on('error', no).on('timeout', () => { asked.destroy(); no(); });
});

export function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
