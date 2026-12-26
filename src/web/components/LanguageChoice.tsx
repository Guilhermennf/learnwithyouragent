import { LOCALES, locale, t } from '../../shared/i18n.ts';
import { changeLanguage } from '../lib/language.ts';

/** The language of the app itself. Each name is written in its own language, so nobody gets lost in a wrong one. */
export const LanguageChoice = ({ id }: { id?: string }) => (
  <select id={id} className="language" aria-label={id ? undefined : t('Language')} value={locale()} onChange={e => void changeLanguage(e.target.value)}>
    {LOCALES.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
  </select>
);
