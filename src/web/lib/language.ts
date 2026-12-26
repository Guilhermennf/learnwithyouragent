// Which language the app speaks on this device: the one the person picked here, or else the one the device is set to.
import { direction, has, setLocale } from '../../shared/i18n.ts';

const FILES = import.meta.glob<Record<string, string>>('../../../locales/*.json', { import: 'default' });
const file = (code: string) => FILES[`../../../locales/${code}.json`];
const known = (code: string) => code === 'en' || !!file(code);

const ofDevice = () => navigator.languages.map(l => l.split('-')[0].toLowerCase()).find(known) ?? 'en';
/** A link can ask for a language too: `?language=pt`. */
const picked = () => { try { return [new URLSearchParams(location.search).get('language'), localStorage.getItem('language')].find(code => code && known(code)); } catch { return null; } };

export async function speak(code = picked() ?? ofDevice()) {
  const texts = has(code) ? undefined : await file(code)?.().catch(() => undefined);
  setLocale(code, texts);
  Object.assign(document.documentElement, { lang: code, dir: direction(code) });
}

let repaint = () => {};
export const onLanguage = (work: () => void) => { repaint = work; };
export async function changeLanguage(code: string) {
  try { localStorage.setItem('language', code); } catch { /* it still holds until the page closes */ }
  if (location.search) history.replaceState(null, '', location.pathname + location.hash); // the link asked for another one
  await speak(code);
  repaint();
}
