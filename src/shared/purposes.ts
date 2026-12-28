// What people learn a language for. The names are on the first screen. The topics below them make a good first plan
// possible without any AI: each one is a moment that people really meet, and something they can do out loud afterwards.
import { later, t } from './i18n.ts';
import { PURPOSES, type Purpose } from './schema.ts';

type Start = [title: string, outcome: string];
/** These go through t() where they are shown. */
export const PURPOSE_INFO: Record<Purpose, { name: string; topics: Start[] }> = {
  software: { name: later('Software development'), topics: [
    [later('The daily stand-up'), later('Say what you finished, what comes next and what blocks you')],
    [later('Explain a system you built'), later('Explain it in two minutes to somebody who does not know it')],
    [later('Talk about a bug'), later('Say what broke, why it broke and how you fixed it')],
    [later('Compare two technologies'), later('Name what each one costs, and say which one you would choose')],
  ] },
  interview: { name: later('Job interviews'), topics: [
    [later('Tell me about yourself'), later('Introduce yourself in 90 seconds, with one result you are proud of')],
    [later('A problem you solved'), later('Tell one story: what happened, what you did and how it ended')],
    [later('Strengths and weak points'), later('Name one of each, with an honest example')],
    [later('Your questions for them'), later('Ask three good questions about the job and the team')],
  ] },
  work: { name: later('My job'), topics: [
    [later('Introduce yourself at work'), later('Say what you do and what you are working on')],
    [later('An update in a meeting'), later('Say what is done, what comes next and what you need')],
    [later('Agree and disagree'), later('Give your opinion politely, with a reason')],
    [later('A phone call'), later('Open the call, say why you are calling and end it well')],
  ] },
  travel: { name: later('Travel'), topics: [
    [later('At the hotel'), later('Check in, ask a question and solve a small problem')],
    [later('In a restaurant'), later('Order, ask about a dish and pay')],
    [later('Ask for the way'), later('Ask for the way and repeat the answer to be sure')],
    [later('When something goes wrong'), later('Explain the problem and ask for help')],
  ] },
  daily: { name: later('Everyday life'), topics: [
    [later('Introduce yourself'), later('Say who you are, where you live and what you like')],
    [later('Your day'), later('Tell somebody what you did today')],
    [later('Small talk'), later('Start a conversation and keep it going for two minutes')],
    [later('Plans with a friend'), later('Suggest a time and a place, and react to another idea')],
  ] },
  exam: { name: later('A language exam'), topics: [
    [later('Describe a picture'), later('Say what you see, what is happening and what may happen next')],
    [later('Give your opinion'), later('Say what you think, with two reasons and an example')],
    [later('Compare two choices'), later('Name the good and the bad side of each, then choose one')],
    [later('Two minutes about one topic'), later('Speak without long pauses: a beginning, two points and an end')],
  ] },
};

/** What a goal in somebody's own words is about, as far as it shares a word with the names above. A guess, for a plan that no AI makes. */
export function purposesIn(goal: string): Purpose[] {
  const words = (text: string) => text.toLowerCase().match(/\p{L}{4,}/gu) ?? [], said = words(goal);
  const alike = (a: string, b: string) => { const n = Math.max(4, Math.min(a.length, b.length) - 1); return a.slice(0, n) === b.slice(0, n); }; // "interview" and "interviews"
  return PURPOSES.filter(p => words(`${PURPOSE_INFO[p].name} ${t(PURPOSE_INFO[p].name)}`).some(name => said.some(word => alike(word, name))));
}
