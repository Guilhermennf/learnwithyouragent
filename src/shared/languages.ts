/** Languages to learn, and to come from. The English name goes to the AI. People read the name in the language of the app. */
export const LANGUAGES = ([
  ['en-US', 'English'], ['es-ES', 'Spanish'], ['pt-BR', 'Portuguese'], ['fr-FR', 'French'], ['de-DE', 'German'], ['it-IT', 'Italian'], ['nl-NL', 'Dutch'], ['sv-SE', 'Swedish'], ['no-NO', 'Norwegian'], ['da-DK', 'Danish'],
  ['fi-FI', 'Finnish'], ['pl-PL', 'Polish'], ['cs-CZ', 'Czech'], ['hu-HU', 'Hungarian'], ['ro-RO', 'Romanian'], ['el-GR', 'Greek'], ['uk-UA', 'Ukrainian'], ['ru-RU', 'Russian'], ['tr-TR', 'Turkish'], ['ar-SA', 'Arabic'],
  ['he-IL', 'Hebrew'], ['fa-IR', 'Persian'], ['hi-IN', 'Hindi'], ['bn-BD', 'Bengali'], ['id-ID', 'Indonesian'], ['vi-VN', 'Vietnamese'], ['th-TH', 'Thai'], ['ja-JP', 'Japanese'], ['ko-KR', 'Korean'], ['zh-CN', 'Chinese'],
] as const).map(([code, name]) => ({ code: code as string, name: name as string }));

/** "pt" out of "pt-BR". Devices in Norway name one of the two ways to write Norwegian. */
const root = (code: string) => { const [first] = code.toLowerCase().split('-'); return first === 'nb' || first === 'nn' ? 'no' : first; };
export const sameLanguage = (a: string, b: string) => root(a) === root(b);
/** The entry of the list, also when the code names another country. */
export const languageOf = (code: string) => LANGUAGES.find(l => l.code === code) ?? LANGUAGES.find(l => sameLanguage(l.code, code));
/** The first guess: people learn the language that their device does not speak. If somebody picked a language for the app, it comes first in the list. */
export function firstLanguages(device: readonly string[]) {
  const [english, spanish] = LANGUAGES, native = device.filter(d => !/^en\b/i.test(d)).map(languageOf).find(Boolean) ?? english;
  return { native, target: native === english ? spanish : english };
}
