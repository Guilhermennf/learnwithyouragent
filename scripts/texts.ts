// Every sentence of the app that a language file has to hold.
// npm run texts           says for each language what is missing and what nobody uses anymore
// npm run texts -- it     writes locales/it.json: what is there stays, and every missing sentence is empty, ready to be filled in
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseSync } from 'vite';
import { LOCALES, PLURALS } from '../src/shared/i18n.ts';

type Node = { type: string; start: number; [part: string]: any };
const src = new URL('../src/', import.meta.url), WORDS = /\p{L}{2,}/u;
/** Attributes that a person can see or hear. */
const SHOWN = new Set(['label', 'title', 'hint', 'placeholder', 'aria-label', 'alt', 'lead', 'over', 'action', 'text']);

const literals = (n?: Node): string[] => !n ? [] : n.type === 'Literal' && typeof n.value === 'string' ? [n.value] : n.type === 'TemplateLiteral' && !n.expressions.length ? [n.quasis[0].value.cooked] : n.type === 'ConditionalExpression' ? [...literals(n.consequent), ...literals(n.alternate)] : [];

/** `keys` are the sentences that go through t() or later(). `bare` are words on the screen that do not. */
export function readTexts() {
  const keys = new Map<string, string>(Object.keys(PLURALS).map(k => [k, 'shared/i18n.ts'])), bare: string[] = [];
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }).map(f => f.replaceAll('\\', '/')).filter(f => /\.tsx?$/.test(f))) {
    const code = readFileSync(new URL(file, src), 'utf8'), at = (n: Node) => `${file}:${code.slice(0, n.start).split('\n').length}`;
    const walk = (n: any) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n.type !== 'string') return;
      if (n.type === 'CallExpression' && ['t', 'later'].includes(n.callee.name ?? n.callee.property?.name)) for (const key of literals(n.arguments[0])) if (!keys.has(key)) keys.set(key, at(n));
      if (n.type === 'JSXText' && WORDS.test(n.value)) bare.push(`${at(n)}  ${n.value.trim()}`);
      if (n.type === 'JSXAttribute' && SHOWN.has(n.name.name)) for (const text of literals(n.value?.type === 'JSXExpressionContainer' ? n.value.expression : n.value)) if (WORDS.test(text)) bare.push(`${at(n)}  ${n.name.name}="${text}"`);
      for (const part of Object.values(n)) if (part && typeof part === 'object') walk(part);
    };
    walk(parseSync(file, code).program);
  }
  return { keys, bare };
}

/** What the file of a language has to hold: a sentence with a number has one form for each way of counting. Arabic has six. Forms for millions are left out. */
export function wanted(code: string, keys: Iterable<string> = readTexts().keys.keys()) {
  const rules = new Intl.PluralRules(code), forms = ['zero', 'one', 'two', 'few', 'many', 'other'].filter(form => Array.from({ length: 1000 }, (_, n) => rules.select(n)).includes(form as Intl.LDMLPluralRule));
  return [...keys].flatMap(key => (PLURALS[key] ? forms.map(form => `${key}_${form}`) : [key]));
}
export const readLocale = (code: string): Record<string, string> => { const file = new URL(`../locales/${code}.json`, import.meta.url); return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; };

if (import.meta.main) {
  const keys = [...readTexts().keys.keys()], [code] = process.argv.slice(2);
  if (code) {
    const have = readLocale(code), all = Object.fromEntries(wanted(code, keys).map(k => [k, have[k] ?? '']));
    writeFileSync(new URL(`../locales/${code}.json`, import.meta.url), `${JSON.stringify(all, null, 2)}\n`);
    console.log(`locales/${code}.json: ${Object.values(all).filter(v => !v).length} of ${Object.keys(all).length} sentences are empty.`);
  } else for (const { code: c } of LOCALES.slice(1)) {
    const have = readLocale(c), want = wanted(c, keys);
    console.log(`${c}: ${want.filter(k => !have[k]).length} of ${want.length} missing, ${Object.keys(have).filter(k => !want.includes(k)).length} not used`);
  }
}
