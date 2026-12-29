// Uses the finished website like a visitor: read the page, find the download, try the demo.
// Run it with `npm run test:e2e`. It needs Chrome or Edge, and it never leaves this computer.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { preview } from 'vite';
import { readLocale } from '../scripts/texts.ts';
import { findBrowser, openPage } from '../src/server/browser.ts';
import { LOCALES } from '../src/shared/i18n.ts';
import { installRequest } from '../src/shared/request.ts';

const site = await preview({ mode: 'site', logLevel: 'warn', preview: { port: 0, host: '127.0.0.1' } }), base = site.resolvedUrls!.local[0].replace(/\/$/, '');
after(() => site.close());
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

async function visitor({ phone = false, language = 'en-US', path = '/' } = {}) {
  const width = phone ? 390 : 1280, height = phone ? 844 : 820, problems: string[] = [];
  const page = await openPage('about:blank', { width, height, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  page.on('Runtime.exceptionThrown', e => problems.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text));
  page.on('Log.entryAdded', e => { if (e.entry.level === 'error') problems.push(`${e.entry.text} ${e.entry.url ?? ''}`); }); // also what the security rules of the page refuse
  await page.send('Log.enable');
  await page.send('Emulation.setUserAgentOverride', { userAgent: phone ? IPHONE : WINDOWS, acceptLanguage: language });
  if (phone) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  await page.send('Page.navigate', { url: base + path });
  const text = () => page.evaluate<string>('document.body.innerText');
  const until = async (what: string, expression: string, ms = 20_000) => { for (const end = Date.now() + ms; ;) { if (await page.evaluate(expression).catch(() => false)) return; if (Date.now() > end) throw new Error(`Waited too long for ${what}. On the screen:\n${(await text()).slice(0, 800)}`); await sleep(100); } };
  const sees = (words: string) => until(`"${words}"`, `document.body.innerText.includes(${JSON.stringify(words)})`);
  const press = async (label: string) => {
    const find = `[...document.querySelectorAll('button, a, label')].find(b => !b.disabled && b.getClientRects().length && ((b.innerText ?? '') + ' ' + (b.getAttribute('aria-label') ?? '')).includes(${JSON.stringify(label)}))`;
    await until(`the button "${label}"`, `!!${find}`); await page.evaluate(`${find}.click()`); await sleep(150);
  };
  const write = async (field: string, value: string) => { await until(field, `!!document.querySelector('${field}')`); await page.evaluate(`(() => { const e = document.querySelector('${field}'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); };
  const fits = async (where: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), `${where} is wider than the screen`);
  return { ...page, problems, text, until, sees, press, write, fits };
}

const skip = findBrowser() ? false : 'Chrome or Edge is not installed';

test('on a computer the page leads to the download', { skip }, async () => {
  const v = await visitor();
  try {
    await v.sees('Learn a language by speaking it'); await v.fits('The page');
    const links = await v.evaluate<string[]>(`[...document.querySelectorAll('a[href*="/releases/"]')].map(a => a.href)`), file = (system: string) => `https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-${system}.zip`;
    assert.equal(links[0], file('windows'), 'the first button is for this system');
    assert.deepEqual([...new Set(links)].sort(), ['linux', 'mac', 'mac-intel', 'windows'].map(file).sort());
    await v.until('the film', `document.querySelector('video').readyState > 0`);
    assert.ok(await v.evaluate<number>(`document.querySelector('video').duration`) < 25);

    // One click next to the download copies the whole installation for the visitor's own AI. The box further down shows the same text.
    // The page writes into a list instead of the clipboard, because that one belongs to the person who runs this test.
    await v.evaluate('window.copies = []; navigator.clipboard.writeText = async text => { copies.push(text); }');
    await v.press('Copy install prompt'); await v.sees('Now paste it into Claude Code or Codex');
    await v.press('Copy prompt');
    assert.equal(await v.evaluate(`document.querySelector('#ai textarea').value`), installRequest());
    assert.deepEqual(await v.evaluate('copies'), [installRequest(), installRequest()]);

    // Some browsers inside other apps keep the clipboard closed. Then the visitor finds the text selected.
    await v.evaluate(`navigator.clipboard.writeText = () => Promise.reject(new Error('closed')); document.execCommand = () => false; scrollTo(0, 0)`);
    await v.press('Copied'); await v.sees('Copy install prompt');
    await v.until('the text', `(() => { const box = document.querySelector('#ai textarea'), at = box.getBoundingClientRect(); return document.activeElement === box && box.selectionEnd === box.value.length && at.top < innerHeight && at.bottom > 0; })()`);
    assert.deepEqual(v.problems, []);
  } finally { await v.close(); }
});

test('on a phone the demo shows a whole session, and saves nothing', { skip }, async () => {
  const v = await visitor({ phone: true });
  try {
    await v.sees('Send the link to my computer'); await v.sees('Copy install prompt'); await v.fits('The page');
    assert.ok(!(await v.text()).includes('Download for'), 'the app does not run on a phone');
    await v.press('See a demo'); await v.sees('This is a demo'); await v.fits('Today');
    await v.press('Start session'); await v.press('Show answer'); await v.press('I said it');
    await v.press('Next: Listen'); await v.press('Play'); await v.sees('Pause'); // the recorded voice of the lesson plays
    await v.press('Next: Speak');
    await v.until('the record button', `!!document.querySelector('.shutter')`); await v.evaluate(`document.querySelector('.shutter').click()`);
    await v.until('the recording', `document.querySelector('.record')?.dataset.on === 'true'`); await sleep(2500); await v.evaluate(`document.querySelector('.shutter').click()`);
    await v.write('.after textarea', 'The app send the request to the API.'); await v.press('Get feedback');
    await v.sees('This demo has no AI behind it.'); await v.fits('The answer of the demo');
    await v.press('See an example'); await v.press('Feedback'); await v.sees('Let me explain what we changed.');

    // The chat has an example of a changed plan, and says that the demo has no AI. It covers the page, so nothing behind it moves.
    await v.press('Chat with your AI'); await v.sees('New topic'); await v.sees('Could I step in for a moment?');
    await v.write('.chat textarea', 'Fifteen minutes a day, please.'); await v.press('Send'); await v.sees('In the app, your own AI answers here.'); await v.fits('The chat');
    assert.ok(await v.evaluate(`document.querySelector('.chat').matches(':modal')`)); await v.press('Close');

    for (const [screen, words] of [['topics', 'Interviews'], ['topics/incidents', 'Your recordings'], ['shadow', 'Real speakers'], ['cards', 'New card'], ['progress', 'Minutes you spoke'], ['settings', 'Look']]) { await v.evaluate(`location.hash = '#/${screen}'`); await v.sees(words); await v.fits(screen); }
    assert.equal(await v.evaluate(`indexedDB.databases().then(d => d.length)`), 0);
    await v.send('Page.reload'); await v.evaluate(`location.hash = '#/cards'`); await v.sees('Review 8 cards'); // everything is new again
    await v.press('Get the app'); await v.sees('Start in a minute');
    assert.deepEqual(v.problems, []);
  } finally { await v.close(); }
});

test('the page speaks the language of the device, and the person can change it', { skip }, async () => {
  const v = await visitor({ phone: true, language: 'pt-BR,pt,en' }), pt = readLocale('pt'), ar = readLocale('ar');
  const page = () => v.evaluate<string[]>(`[document.documentElement.lang, document.documentElement.dir, document.querySelector('video')?.getAttribute('src') ?? '']`);
  try {
    await v.sees(pt['Learn a language by speaking it']); await v.fits('The page in Portuguese');
    assert.deepEqual(await page(), ['pt', 'ltr', '/demo.pt.mp4']);
    await v.press(pt['See a demo']); await v.sees(pt['Start session']); await v.fits('Today in Portuguese'); await v.press(pt['Get the app']);

    await v.evaluate(`(() => { const s = document.querySelector('select.language'); s.value = 'ar'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await v.sees(ar['Learn a language by speaking it']); await v.fits('The page in Arabic');
    assert.deepEqual(await page(), ['ar', 'rtl', '/demo.en.mp4'], 'Arabic runs from right to left');
    await v.send('Page.reload'); await v.sees(ar['Learn a language by speaking it']);
    assert.deepEqual(v.problems, []);
  } finally { await v.close(); }
});

test('the bar of a topic shows every word, in every language', { skip }, async () => {
  const v = await visitor({ path: '/#/try' }), hidden: string[] = [], size = (width: number) => v.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
  try {
    await v.sees('This is a demo'); await v.evaluate(`location.hash = '#/topics/incidents'`);
    for (const { code } of LOCALES) {
      await size(1280); await v.evaluate(`localStorage.setItem('language', '${code}')`); await v.send('Page.reload');
      await v.until(`the topic in ${code}`, `document.documentElement.lang === '${code}' && !!document.querySelector('.tabs')`);
      for (const width of [1280, 834, 768, 375]) { // a computer, two tablets and a phone. A slow browser keeps the larger letters for a moment, so this goes from wide to narrow and waits
        await size(width);
        await v.until('the bar', `innerWidth === ${width} && (() => { const bar = document.querySelector('.tabs'); return bar.scrollWidth <= bar.clientWidth; })()`, 5000).catch(() => hidden.push(`${code} at ${width}px`));
      }
    }
    assert.deepEqual(hidden, []); assert.deepEqual(v.problems, []);
  } finally { await v.close(); }
});

test('the bar of a phone and the button of the chat stand next to each other, in every language', { skip }, async () => {
  const v = await visitor({ phone: true, path: '/#/try' }), wrong: string[] = [];
  try {
    await v.sees('This is a demo');
    for (const { code } of LOCALES) for (const width of [390, 360, 320]) {
      await v.send('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 2, mobile: true });
      await v.evaluate(`localStorage.setItem('language', '${code}')`); await v.send('Page.reload');
      await v.until(`the bar in ${code}`, `document.documentElement.lang === '${code}' && innerWidth === ${width} && !!document.querySelector('.chat-round')`);
      // Every word inside the bar and apart from the next one, the button apart from the bar, and both on the screen.
      await v.until('the bar', `(() => {
        const box = e => e.getBoundingClientRect(), apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, bar = box(document.querySelector('.rail')), chat = box(document.querySelector('.chat-round'));
        const words = [...document.querySelectorAll('.rail li a > span')].filter(e => e.getClientRects().length).map(e => { const r = document.createRange(); r.selectNodeContents(e); return box(r); });
        return words.length === 5 && words.every(w => w.left >= bar.left && w.right <= bar.right) && words.every((w, i) => words.slice(i + 1).every(x => apart(w, x))) && apart(bar, chat) && [bar, chat].every(r => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight);
      })()`, 5000).catch(() => wrong.push(`${code} at ${width}px`));
      await v.evaluate(`document.querySelector('.chat-round').click()`); await v.until('the chat', `!!document.querySelector('.chat[open] .chat-changes')`); await sleep(400);
      if (!await v.evaluate(`(() => { const chat = document.querySelector('.chat'), log = document.querySelector('.chat-log'); return log.scrollWidth <= log.clientWidth && chat.getBoundingClientRect().width === innerWidth && document.querySelector('.chat header').scrollWidth <= innerWidth; })()`)) wrong.push(`the chat in ${code} at ${width}px`);
    }
    assert.deepEqual(wrong, []); assert.deepEqual(v.problems, []);
  } finally { await v.close(); }
});

test('a link opens the demo directly', { skip }, async () => {
  const v = await visitor({ phone: true, path: '/#/try' });
  try { await v.sees('This is a demo'); await v.sees('Explain how a system works'); assert.deepEqual(v.problems, []); } finally { await v.close(); }
});
