// What is said in the demo videos. The voices are the clock: every picture waits for its line, so a new recording moves the film with it.
// Both films follow one sentence. The learner freezes on it in a meeting, practises it in the app, and says it well in the same meeting.
export type Who = 'narrator' | 'learner' | 'maya';
export type Line = {
  id: string; who: Who; /** quiet before the line, in seconds */ wait: number; /** text, and pauses inside the line */ say: (string | number)[]; /** quiet after the line, so that people can read */ rest?: number;
  /** starts `wait` seconds after the start of the line before it, so that both are heard */ along?: boolean; /** 1 is as loud as every other line */ volume?: number;
};

/** Voices of the app itself. To use your own, save a recording as demo/voice/<id>.wav. */
export const VOICES: Record<Who, string> = { narrator: 'af_heart', learner: 'am_michael', maya: 'bf_emma' };

const WRONG = 'The payment service was down since nine until ten yesterday.', RIGHT = 'The payment service was down from nine to ten yesterday.';
const ASK: Line = { id: 'ask', who: 'maya', wait: 0.35, say: ['What happened to payments yesterday?'] };
const FREEZE: Line = { id: 'freeze', who: 'learner', wait: 1.1, say: ['The payment service was,', 0.55, 'was down,', 0.7, 'since nine, until ten.'], rest: 0.75 };
const COACH: Line = { id: 'coach', who: 'narrator', wait: 0.45, say: ['This app turns the AI agent you already have into a speaking coach.'] };
const THANKS: Line = { id: 'thanks', who: 'maya', wait: 0.3, say: ['Great, thank you.'], rest: 0.35 };

/** For the website: 1920 x 1080, a bit more than a minute and a half. */
export const WIDE: Line[] = [
  ASK, FREEZE,
  { id: 'write', who: 'narrator', wait: 0.25, say: ['Many developers read and write English all day.', 0.25, 'Then someone asks them to speak.'] },
  { id: 'cards', who: 'narrator', wait: 0.55, say: ['More flashcards do not fix that.', 0.3, 'Speaking does.'], rest: 0.2 },
  COACH,
  { id: 'lesson', who: 'narrator', wait: 0.6, say: ['First, you watch a short lesson.', 0.25, 'Your agent writes it as text, and the app draws it and speaks it.'], rest: 0.4 },
  { id: 'explain', who: 'narrator', wait: 0.35, say: ['Then you explain the topic in your own words.'] },
  { id: 'wrong', who: 'learner', wait: 0.35, say: [WRONG] },
  { id: 'fixed', who: 'narrator', wait: 0.45, say: ['About twelve seconds later, your own message comes back, fixed.'], rest: 2 },
  { id: 'shadow', who: 'narrator', wait: 0.2, say: ['Then you say the better version, together with the voice.'] },
  { id: 'model', who: 'narrator', wait: 0.35, say: [RIGHT], volume: 0.45 },
  { id: 'repeat', who: 'learner', wait: 0.24, say: [RIGHT], along: true, rest: 0.6 },
  { id: 'card', who: 'narrator', wait: 0.2, say: ['And the sentence comes back as a card, until it is yours.'], rest: 0.6 },
  { id: 'computer', who: 'narrator', wait: 0.45, say: ['There is no account, and no server of ours.', 0.25, 'On your computer, the app starts Claude Code or Codex, with your own plan.'], rest: 0.35 },
  { id: 'website', who: 'narrator', wait: 0.3, say: ['On the website, the same code runs inside the page.', 0.25, 'And a QR code opens your app on your phone.'], rest: 0.65 },
  { id: 'test', who: 'narrator', wait: 0.45, say: ['Does the feedback work? We test it.', 0.2, 'Twenty talks, with thirty-eight mistakes inside.', 0.15, 'Claude finds all of them.'], rest: 0.5 },
  { id: 'alone', who: 'narrator', wait: 0.3, say: ['And it leaves good English alone.', 0.25, 'The simple request, correct my English, changed good sentences twelve times.'], rest: 0.9 },
  { ...ASK, id: 'ask-again', wait: 0.6 },
  { id: 'right', who: 'learner', wait: 0.3, say: [RIGHT, 0.2, 'We found the bug and fixed it.'] },
  THANKS,
  { id: 'end', who: 'narrator', wait: 0.7, say: ['Learn With Your Agent.', 0.2, 'Free and open source. Try it in your browser.'], rest: 2.2 },
];

/** For phones and feeds: 1080 x 1920, half a minute. */
export const TALL: Line[] = [
  ASK, FREEZE,
  { id: 'write', who: 'narrator', wait: 0.2, say: ['Many developers write English all day.', 0.15, 'Then someone asks them to speak.'] },
  { ...COACH, wait: 0.35 },
  { id: 'explain', who: 'narrator', wait: 0.4, say: ['You explain something in your own words.'] },
  { id: 'fixed', who: 'narrator', wait: 0.3, say: ['About twelve seconds later, your message comes back, fixed.'], rest: 2 },
  { id: 'right', who: 'learner', wait: 0.6, say: [RIGHT] },
  THANKS,
  { id: 'end', who: 'narrator', wait: 0.5, say: ['Learn With Your Agent.', 0.15, 'Free and open source.'], rest: 2 },
];

/** What the website shows before the film starts: this many seconds after the end of that line. */
export const POSTER = { id: 'fixed', after: 1.2 };
