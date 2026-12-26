// The small server answers in the language of the page that asked. In the terminal it uses the one of the computer.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MiddlewareHandler } from 'hono';
import { has, locale, setLocale } from '../shared/i18n.ts';
import { ROOT } from './paths.ts';

export function useLanguage(code: string) {
  if (code === locale() || !/^[a-z]{2,3}$/.test(code)) return;
  const file = join(ROOT, 'locales', `${code}.json`);
  if (!has(code) && existsSync(file)) setLocale(code, JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>);
  else setLocale(code);
}
export const ofComputer = () => Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0];
/** One person uses the app at a time, so the last page that asked decides. */
export const language: MiddlewareHandler = async (c, next) => { const wanted = c.req.header('x-language'); if (wanted) useLanguage(wanted); await next(); };
