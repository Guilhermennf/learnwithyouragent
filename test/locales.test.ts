// The app in other languages: no sentence is missing, and a translation keeps the values and the marks of the English one.
import './home.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLocale, readTexts, wanted } from '../scripts/texts.ts';
import { createApp } from '../src/server/http.ts';
import { loadPacks } from '../src/server/packs.ts';
import { openFile } from '../src/server/sqlite.ts';
import { LOCALES, PLURALS, date, direction, number, setLocale, t } from '../src/shared/i18n.ts';

const { keys, bare } = readTexts(), others = LOCALES.slice(1).map(l => l.code), marks = (s: string) => (s.match(/\{\w+\}|<\/?\w+>/g) ?? []).sort().join(' ');
const speak = (code: string) => setLocale(code, readLocale(code));

test('every language has every sentence, and none that the app does not use', () => {
  assert.ok(keys.size > 800);
  for (const code of others) {
    const have = readLocale(code), want = wanted(code, keys.keys());
    assert.deepEqual(want.filter(k => !have[k]?.trim()), [], `${code}: missing. \`npm run texts -- ${code}\` adds them to the file.`);
    assert.deepEqual(Object.keys(have).filter(k => !want.includes(k)), [], `${code}: not used`);
  }
});

test('a translation keeps the values and the marks of the sentence', () => {
  for (const code of others) for (const [key, text] of Object.entries(readLocale(code))) {
    const [, sentence, form] = key.match(/^(.*)_(zero|one|two|few|many|other)$/s) ?? [], counted = sentence !== undefined && sentence in PLURALS;
    // "One card" and "no cards" may say the number as a word.
    const right = counted ? [marks(sentence), ...(['zero', 'one', 'two'].includes(form) ? [marks(sentence.replace(/\{(count|number)\}/, ''))] : [])] : [marks(key)];
    assert.ok(right.includes(marks(text)), `${code}: ${key} -> ${text}`);
  }
});

test('no words on a screen forget the translation', () => {
  const names = ['Learn With', 'Your Agent', 'GitHub', 'Mac (Intel)', 'Guilherme Nunes'], example = ['The payment service was down', 'since', 'nine', 'until', 'ten.', 'from', 'to'];
  const left = bare.filter(b => { const [, file, words] = b.match(/^(\S+):\d+ {2}(.*)$/s)!; return !names.includes(words) && !(file === 'web/local/Welcome.tsx' && example.includes(words)) && !/^placeholder="(https:|0:00|C:\\)/.test(words); });
  assert.deepEqual(left, [], 'Put these sentences in t()');
});

test('a number takes the word that its language wants', () => {
  try {
    const said = (code: string, ...counts: number[]) => { speak(code); return counts.map(count => t('{count} cards', { count })); };
    assert.deepEqual(said('en', 1, 2), ['1 card', '2 cards']);
    assert.deepEqual(said('pt', 0, 1, 2), ['0 cartões', '1 cartão', '2 cartões']);
    assert.deepEqual(said('ar', 0, 1, 2, 3, 11, 100), ['لا توجد بطاقات', 'بطاقة واحدة', 'بطاقتان', '3 بطاقات', '11 بطاقة', '100 بطاقة']);
    assert.deepEqual([direction('ar'), direction('pt'), number(1234.5, 1)], ['rtl', 'ltr', '1,234.5'], 'Arabic keeps the digits that the sentences use');
    speak('de');
    assert.deepEqual([number(1234.5, 1), date(new Date(2026, 0, 5), { day: 'numeric', month: 'long' })], ['1.234,5', '5. Januar']);
  } finally { setLocale('en'); }
});

test('the server answers in the language of the page that asks', async () => {
  try {
    const { app } = createApp({ db: openFile(':memory:'), packs: loadPacks() });
    const ask = async (language: string) => { const r = await app.request('http://localhost/api/plan', { method: 'POST', headers: { host: 'localhost:4747', 'x-app': '1', 'x-language': language, 'content-type': 'application/json' }, body: '{"useAgent":false}' }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } }); return ((await r.json()) as { error: string }).error; };
    const english = 'Answer the first questions before this.';
    assert.deepEqual([await ask('en'), await ask('es'), await ask('xx'), await ask('../../etc')], [english, 'Responde antes las primeras preguntas.', english, english]);
  } finally { setLocale('en'); }
});
