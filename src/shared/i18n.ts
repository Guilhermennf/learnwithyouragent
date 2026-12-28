// The words of the app in the learner's language, with i18next. The English sentence is its own key: the code stays
// readable, and a sentence that nobody translated yet appears in English. Every other language is one file in /locales.
import i18next from 'i18next';

/** The languages the app itself speaks. To add one: a file in /locales and a line here. `npm test` says what is missing. */
export const LOCALES = [
  { code: 'en', name: 'English' }, { code: 'pt', name: 'Português' }, { code: 'es', name: 'Español' }, { code: 'fr', name: 'Français' }, { code: 'de', name: 'Deutsch' }, { code: 'ar', name: 'العربية' },
];

/** English only needs a file of its own for these: one card, two cards. */
export const PLURALS: Record<string, [one: string, other: string]> = {
  '{count} answers, all done.': ['{count} answer, all done.', '{count} answers, all done.'],
  '{count} cards': ['{count} card', '{count} cards'],
  '{count} cards added.': ['{count} card added.', '{count} cards added.'],
  '{count} cards imported.': ['{count} card imported.', '{count} cards imported.'],
  '{count} cards left': ['{count} card left', '{count} cards left'],
  '{count} cards updated with newer reviews.': ['{count} card updated with newer reviews.', '{count} cards updated with newer reviews.'],
  '{count} cards with {reviews} reviews.': ['{count} card with {reviews} reviews.', '{count} cards with {reviews} reviews.'],
  '{count} images or sounds will not be copied.': ['{count} image or sound will not be copied.', '{count} images or sounds will not be copied.'],
  '{count} long pauses': ['{count} long pause', '{count} long pauses'],
  '{count} requests': ['{count} request', '{count} requests'],
  '{count} sentences added to your cards.': ['{count} sentence added to your cards.', '{count} sentences added to your cards.'],
  '{count} without an answer': ['{count} without an answer', '{count} without an answer'],
  '{count} words did not come through. Say them a little slower.': ['One word did not come through. Say it a little slower.', '{count} words did not come through. Say them a little slower.'],
  'About {count} minutes left in this part.': ['About {count} minute left in this part.', 'About {count} minutes left in this part.'],
  'Add {count} cards': ['Add {count} card', 'Add {count} cards'],
  'Backup read, {count} changes.': ['Backup read, {count} change.', 'Backup read, {count} changes.'],
  'Import {count} cards': ['Import {count} card', 'Import {count} cards'],
  'Keep {count} sentences': ['Keep {count} sentence', 'Keep {count} sentences'],
  'Keep {count} sentences and finish': ['Keep {count} sentence and finish', 'Keep {count} sentences and finish'],
  'Last used {count} minutes ago': ['Last used {count} minute ago', 'Last used {count} minutes ago'],
  'Review {count} cards': ['Review {count} card', 'Review {count} cards'],
  '{number} mo': ['{number} mo', '{number} mo'],
  '{number} y': ['{number} y', '{number} y'],
  '<n>{number}</n> cards to say today': ['<n>{number}</n> card to say today', '<n>{number}</n> cards to say today'],
  '<n>{number}</n> minutes of your own voice': ['<n>{number}</n> minute of your own voice', '<n>{number}</n> minutes of your own voice'],
  '<n>{number}</n> minutes of your own voice this week': ['<n>{number}</n> minute of your own voice this week', '<n>{number}</n> minutes of your own voice this week'],
  '<n>{number}</n> seconds of your own voice': ['<n>{number}</n> second of your own voice', '<n>{number}</n> seconds of your own voice'],
};

const words = i18next.createInstance();
void words.init({
  lng: 'en', fallbackLng: 'en', initAsync: false, keySeparator: false, nsSeparator: false, interpolation: { prefix: '{', suffix: '}', escapeValue: false },
  resources: { en: { translation: Object.fromEntries(Object.entries(PLURALS).flatMap(([key, [one, other]]) => [[`${key}_one`, one], [`${key}_other`, other]])) } },
});

let now = 'en';
export const locale = () => now;
/** Arabic runs from right to left, and the whole page turns with it. */
export const direction = (code = now) => words.dir(code);
/** In Brazil people say "0 minutos". The counting rules of "pt" say "0 minuto", and the ones of "pt-PT" get it right. */
const rules = (code: string) => (code === 'pt' ? 'pt-PT' : code);
export const has = (code: string) => code === 'en' || words.hasResourceBundle(rules(code), 'translation');
export function setLocale(code: string, texts?: Record<string, string>) {
  if (texts) words.addResourceBundle(rules(code), 'translation', texts, false, true);
  now = has(code) ? code : 'en';
}

/** The sentence in the learner's language. A number that changes a word is called `count`. */
export const t = (sentence: string, values: Record<string, string | number> = {}): string => words.t(sentence, { ...values, lng: rules(now) });
/** Marks a sentence in a list that is written once. It goes through `t` at the place where it is shown. */
export const later = (sentence: string) => sentence;

/** "English" is "inglês" for a Portuguese speaker, and "Inglês" at the start of a line. The device knows these names already. */
export const languageName = (code: string, inSentence = false) => { const name = new Intl.DisplayNames([now], { type: 'language', languageDisplay: 'standard' }).of(code.split('-')[0]) ?? code; return inSentence ? name : name.charAt(0).toLocaleUpperCase(now) + name.slice(1); };
/** The browsers do not agree about the digits of Arabic, and the numbers inside our sentences are always 1, 2, 3. */
const region = () => (now === 'en' ? 'en-GB' : `${now}-u-nu-latn`);
export const date = (at: number | Date, style: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString(region(), style);
export const number = (n: number, digits = 0) => n.toLocaleString(region(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 12400 is "12.4K", or "12,4 mil" for a Portuguese speaker. */
export const short = (n: number) => n.toLocaleString(region(), { notation: 'compact', maximumFractionDigits: 1 });
