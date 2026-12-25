// Uses the finished website like a person with a phone: answer the questions, watch, speak, get feedback, review, reload.
// Run it with `npm run test:site`. It needs Chrome or Edge, and it never leaves this computer.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { preview } from 'vite';
import { findBrowser, openPage } from '../src/server/browser.ts';

const site = await preview({ mode: 'site', logLevel: 'warn', preview: { port: 0, host: '127.0.0.1' } }), base = site.resolvedUrls!.local[0].replace(/\/$/, '');
after(() => site.close());

const FEEDBACK = {
  headline: 'Your team knows what is done.', worked: ['You said what comes next.'], structure: '',
  fixes: [{ said: 'The report is finished since yesterday.', better: 'I finished the report yesterday.', why: 'Use the simple past for a finished moment.', kind: 'grammar', situation: 'You say when something was done.', gap: 'I ___ the report yesterday.' }],
  improved: 'I finished the report yesterday. Today I will review the new filter.', next: 'Say who needs to act.',
};

async function phone(path = '/') {
  const page = await openPage('about:blank', { width: 390, height: 844, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }), problems: string[] = [];
  page.on('Runtime.exceptionThrown', e => problems.push(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text));
  page.on('Log.entryAdded', e => { if (e.entry.level === 'error') problems.push(`${e.entry.text} ${e.entry.url ?? ''}`); }); // also what the security rules of the page refuse
  await page.send('Log.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Page.navigate', { url: base + path });
  const text = () => page.evaluate<string>('document.body.innerText');
  const until = async (what: string, expression: string, ms = 20_000) => { for (const end = Date.now() + ms; ;) { if (await page.evaluate(expression).catch(() => false)) return; if (Date.now() > end) throw new Error(`Waited too long for ${what}. On the screen:\n${(await text()).slice(0, 800)}`); await sleep(100); } };
  const sees = (words: string, ms?: number) => until(`"${words}"`, `document.body.innerText.includes(${JSON.stringify(words)})`, ms);
  const press = async (label: string) => {
    const find = `[...document.querySelectorAll('button, a, label')].find(b => !b.disabled && b.getClientRects().length && ((b.innerText ?? '') + ' ' + (b.getAttribute('aria-label') ?? '')).includes(${JSON.stringify(label)}))`;
    await until(`the button "${label}"`, `!!${find}`); await page.evaluate(`${find}.click()`); await sleep(150);
  };
  const write = async (field: string, value: string) => { await until(field, `!!document.querySelector('${field}')`); await page.evaluate(`(() => { const e = document.querySelector('${field}'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); };
  const fits = async (where: string) => assert.ok(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), `${where} is wider than the phone`);
  return { ...page, problems, text, until, sees, press, write, fits };
}

const skip = findBrowser() ? false : 'Chrome or Edge is not installed';

test('a first session on a phone, and everything is still there after a reload', { skip }, async () => {
  const p = await phone();
  try {
    await p.sees('Speak English at work'); await p.fits('The first page');
    await p.press('Start learning');
    await p.sees('What do you want to say with confidence?'); await p.press('Continue'); await p.press('Continue');
    await p.write('textarea', 'Join a team that works in English'); await p.press('Continue');
    await p.press('10 min'); await p.press('Continue');
    await p.sees('OpenRouter'); await p.fits('The agent question'); await p.press('Use the ready-made plan');
    await p.press('Go to today'); await p.fits('Today'); await p.press('Start session');

    await p.press('Play'); await p.sees('Pause'); // the recorded voice of the lesson plays
    await p.press('Next: Speak');
    await p.until('the record button', `!!document.querySelector('.shutter')`); await p.evaluate(`document.querySelector('.shutter').click()`);
    await p.until('the recording', `document.querySelector('.record')?.dataset.on === 'true'`); await sleep(3000); await p.evaluate(`document.querySelector('.shutter').click()`);
    await p.write('.after textarea', 'The report is finished since yesterday. Today I will review the new filter.'); await p.press('Get feedback');
    await p.sees('Copy this request'); await p.write('.paste li:nth-child(2) textarea', `Here you are:\n\`\`\`json\n${JSON.stringify(FEEDBACK)}\n\`\`\``); await p.press('Use this answer');
    await p.sees(FEEDBACK.headline); await p.sees(FEEDBACK.fixes[0].better); await p.fits('Feedback');
    await p.press('Next: Keep'); await p.press('Keep 3 sentences and finish'); await p.sees('Session done.');

    await p.evaluate(`location.hash = '#/review'`); await p.press('Show answer'); await p.press('Said it'); await p.sees('Show answer');
    await sleep(1200); // changes are written after a short pause
    await p.send('Page.reload'); await sleep(800);

    await p.evaluate(`location.hash = '#/cards'`); await p.sees('I finished the report yesterday.'); await p.sees('Learning'); await p.fits('Cards'); // the mark of a card that was answered once
    await p.evaluate(`location.hash = '#/progress'`); await p.sees('Your recordings'); await p.press('Feedback'); await p.sees(FEEDBACK.headline);
    await p.until('the sound of the recording', `document.querySelector('canvas, .wave, .recording') !== null`); await p.fits('Progress');
    assert.deepEqual(p.problems, []);
  } finally { await p.close(); }
});

test('the sample data opens from one link and saves nothing', { skip }, async () => {
  const p = await phone('/#/try');
  try {
    await p.sees('Sample data.'); await p.sees('Bugs, incidents and postmortems');
    for (const [screen, words] of [['topics', 'Interviews'], ['topics/incidents', 'Your recordings'], ['shadow', 'Real speakers'], ['cards', 'Review 8 cards'], ['progress', 'Minutes you spoke'], ['settings', 'On your computer']]) { await p.evaluate(`location.hash = '#/${screen}'`); await p.sees(words); await p.fits(screen); }
    await sleep(900);
    assert.equal(await p.evaluate(`indexedDB.databases().then(d => d.length)`), 0);
    assert.equal(await p.evaluate(`localStorage.getItem('started')`), null);
    assert.deepEqual(p.problems, []);
  } finally { await p.close(); }
});
