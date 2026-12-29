// An invented learner, six weeks in. Nobody real said any of this. The demo on the website shows it, and the pictures
// and videos of this project are made with it, so no person's data is ever on screen.
import { blockMinutes } from './drills.ts';
import { t } from './i18n.ts';
import type { ChatMessage, Drill, Feedback, Profile } from './schema.ts';
import { makeGap } from './text.ts';

const DAY = 86_400_000, HOUR = 3_600_000;

export const SAMPLE_PROFILE: Profile = {
  subject: 'English for software engineers', packId: 'english-for-software-engineers', target: { code: 'en-US', name: 'English' }, native: { code: 'pt-BR', name: 'Portuguese' },
  level: 'B1', purposes: ['software'], explain: 'target', struggles: ['freeze', 'structure', 'mistakes'], goal: 'Speak up in meetings with people from other countries', stuck: '', role: 'Backend developer', topics: [], minutes: 30, sessionsPerUnit: 5,
};

const PLAN = {
  summary: 'You know the technical part. This plan trains you to say the main point first, and to keep going when a word is missing.',
  madeBy: 'sample',
  focus: [
    { name: 'Main point first', why: 'You often start with the background. Say the result, then explain it.' },
    { name: 'Finished actions in the past', why: '“I have done it yesterday” comes back in most of your talks.' },
  ],
  units: [
    { topicId: 'stand-ups', title: 'Stand-ups and quick updates', why: 'You do this every morning.', outcome: 'Give a clear update in 45 seconds: done, next, blocked' },
    { topicId: 'incidents', title: 'Bugs, incidents and postmortems', why: 'You are on call twice a month.', outcome: 'Report what broke, who is affected and what happens next' },
    { topicId: 'explain-a-system', title: 'Explain how a system works', why: 'New people ask you about the payment service.', outcome: 'Walk someone through a system from the big picture down to one request' },
    { topicId: 'meetings', title: 'Speak up in meetings', why: 'You know what to say, but somebody else is faster.', outcome: 'Step in, ask for clarity and disagree politely in a fast meeting' },
  ],
};

/** Not written for the sample: the real answer of Claude Code to this talk, 25 December 2026. */
export const INCIDENT: Feedback = {
  headline: 'Fix your tenses: use simple past for finished events, not present perfect.',
  worked: ['“About two hundred customers could not pay” — clear, concrete impact with a number.', '“We put the index back, and the payments came back in five minutes” — clear cause and result.'],
  structure: 'Yes, the main point (the service was down) comes first, and a listener can follow the order: what broke, who it hit, the fix, next steps.',
  fixes: [
    { said: 'The payment service was down since nine until ten yesterday.', better: 'The payment service was down from nine to ten yesterday.', why: '“Since... until” don’t pair together; fluent speakers say “from... to”.', kind: 'word choice', situation: 'Giving the exact time range an incident lasted.', gap: 'The payment service was down ____ nine ____ ten yesterday.' },
    { said: 'We have found the bug yesterday.', better: 'We found the bug yesterday.', why: '“Yesterday” needs simple past, not present perfect.', kind: 'grammar', situation: 'Saying when your team found the cause of a bug.', gap: 'We ____ the bug yesterday.' },
    { said: 'I will explain you what we changed.', better: 'Let me explain what we changed.', why: '“Explain” doesn’t take a direct object for the person; use “explain to you” or drop “you”.', kind: 'grammar', situation: 'Introducing a short explanation of a fix to the team.', gap: '____ ____ what we changed.' },
    { said: 'Today we are adding an alert for slow queries, so we see the problem before the customers.', better: 'Today we’re adding an alert for slow queries, so we can see the problem before customers do.', why: 'Missing the modal “can” and the comparison needs “customers do” to be complete.', kind: 'grammar', situation: 'Explaining a fix that catches issues before users notice.', gap: 'so we ____ see the problem before customers ____.' },
  ],
  misheard: [],
  improved: 'The payment service was down from nine to ten yesterday. About two hundred customers could not pay. We found the bug yesterday: a new version removed an index, so every query became slow. Let me explain what we changed. We put the index back, and payments came back in five minutes. Today we’re adding an alert for slow queries, so we can see the problem before customers do. The next step is to test every new version with real traffic.',
  next: 'Practice simple past tense for finished events: use it instead of present perfect when you give a time word like “yesterday”.',
};
const UPDATE: Feedback = {
  headline: 'Clear and short. Your listener knows what is next.',
  worked: ['Three parts, in the same order every time.'],
  structure: 'Done, next, blocked. You kept the order and you did not go back.',
  fixes: [
    { said: 'I am working in the checkout since Monday.', better: 'I have been working on the checkout since Monday.', why: 'It started on Monday and still continues, so use “have been working”.', kind: 'grammar', situation: 'You say how long you have had a task.', gap: 'I have ____ ____ on the checkout since Monday.' },
    { said: 'I depend of the design team.', better: 'I depend on the design team.', why: 'It is always “depend on”.', kind: 'word choice', situation: 'You say who you are waiting for.', gap: 'I ____ ____ the design team.' },
  ],
  misheard: [],
  improved: 'I have been working on the checkout since Monday. The error message is ready. Next, I will connect it to the payment service. I depend on the design team for one icon, so I will ask them after this meeting. The old message was the same for every error, so customers did not know what to do. The new one says what happened and how to try again.',
  next: 'Start with the result: “The error message is ready.”',
};

/** [days ago, unit, way of speaking, words a minute, long pauses, what was said, feedback] */
type Said = [number, number, Drill, number, number, string, Feedback?];
const TALKS: Said[] = [
  [40, 0, 'talk', 54, 6, 'Hello. Yesterday I have finish the login page, and today I will to test it. The design is not the same in the mobile, so I need to make some changes. I think it finish tomorrow. I have a doubt about the payment button, but I can ask for the designer later. I have no blocks. It is this.'],
  [38, 0, 'respond', 57, 6, 'I agree with this idea because it is more easy for the team. When everybody say the same three things, the meeting is short. But I think we need to have attention with the time, because some people like to explain all the problem. In my team we are eight, and sometimes the daily has thirty minutes.'],
  [31, 0, 'roleplay', 62, 5, 'Yes, I can help you with this. I am working in the checkout since Monday.\nThe error message is almost ready. I need only the new icon of the design team.\nI think it is ready tomorrow in the morning. If it is late, I will say you before the lunch.'],
  [27, 0, '432', 68, 5, 'I am working in the checkout since Monday. The error message is ready. I depend of the design team for one icon. Next I will connect it with the payment service and I will ask the design team after this meeting. We discovered that the old message was the same for all the errors, so the customer did not know what to do. Now it says what happened and how to try again.', UPDATE],
  [24, 0, 'anchor', 78, 3, 'I have been working on the checkout since Monday. The error message is ready and tested. Next, I will connect it to the payment service. I depend on the design team for one icon, so I will ask them after this meeting. The new message says what happened and how to try again. I have no blockers for now. That’s all from me. Any questions?'],
  [17, 1, 'talk', 74, 4, 'The payment service was down in the morning. The customers could not to pay. We have find the problem and now it is working. It happened because of a new version. We came back to the old version, and after five minutes everything was normal. I will write a document for explain what happened, and we will talk about it on Friday.'],
  [13, 0, '432', 82, 3, 'We finished the search page and it is live. Next we will measure how fast it is. Nothing is blocking us right now, but we wait the answer of the security team. They need to check one library. If they say yes, we can start the second part on Thursday. If they say no, we have another library that does the same thing.'],
  [9, 1, 'respond', 85, 3, 'In short, they lost the data for one hour because the backup did not run. I agree that they told the customers early. That was honest, and it helped people to trust them. I would test the backup every week, because a backup that nobody tests is only a hope. I would also put an alert for when it does not run.'],
  [6, 0, 'talk', 90, 2, 'The report is done and you can read it in the shared folder. Today I will review two pull requests and start the new filter. I am blocked by the test environment, so I will talk with the platform team after this. I expect to finish the filter on Wednesday. If the environment is still down tomorrow, I will work on the documentation first.'],
  [3, 1, 'anchor', 91, 2, 'We are checking it now. About two hundred customers could not pay between nine and ten. The cause was a new version that removed an index. We put it back, and the payments are working again. Nobody lost money. We are checking the orders one by one to be sure. I will write to you again in twenty minutes.'], // closes the topic, so whoever opens the demo starts a new one with its lesson
  [0, 1, 'talk', 95, 2, 'The payment service was down since nine until ten yesterday. About two hundred customers could not pay. We have found the bug yesterday: a new version removed an index, so every query became slow. I will explain you what we changed. We put the index back, and the payments came back in five minutes. Today we are adding an alert for slow queries, so we see the problem before the customers. The next step is to test every new version with real traffic.', INCIDENT],
];
const EXTRA = [13, 6, 0]; // practice outside a session

/** [situation, sentence, days until it comes back, days it is remembered, how often it was said, what you used to say] */
type Kept = [string, string, number, number, number, string?];
const CARDS: Kept[] = [
  ['You say how long you have had a task.', 'I have been working on the checkout since Monday.', 0, 12, 5, 'I am working in the checkout since Monday.'],
  ['You say who you are waiting for.', 'I depend on the design team for one icon.', 0, 9, 4, 'I depend of the design team.'],
  ['You need more time in a meeting.', 'Let me think about that for a second.', 0, 16, 6],
  ['You want to check that people follow you.', 'Does that make sense so far?', 0, 7, 4],
  ['You say what stops you.', 'I’m blocked because I can’t access the test environment.', 0, 5, 3],
  ['You disagree with a plan, politely.', 'I see it a bit differently. Could we look at the numbers first?', 2, 11, 4],
  ['You join in while somebody is speaking.', 'Could I step in for a moment?', 5, 24, 7],
  ['You did not understand the question.', 'Could you say that another way?', 9, 31, 8],
  ['You close your update.', 'That’s all from me. Any questions?', 14, 38, 8],
  ['You open an incident update.', 'We started seeing login errors around ten this morning.', 3, 8, 3],
  ['You say when the cause was found.', 'We found the bug yesterday.', 0, 0, 0, 'We have found the bug yesterday.'],
  ['You say how long a problem lasted.', 'The payment service was down from nine to ten yesterday.', 0, 0, 0, 'The payment service was down since nine until ten yesterday.'],
  ['You start to describe the fix.', 'Let me explain what we changed.', 0, 0, 0, 'I will explain you what we changed.'],
];

/** What they asked their AI for, and what it changed. The chat stays on one computer, so it is not in the backup below. */
export function sampleChat(now = Date.now()): ChatMessage[] {
  const topic = PLAN.units[3].title, at = now - 24 * DAY;
  return [
    { id: 'sample-chat-1', who: 'you', at, text: t('In meetings I know what to say, but somebody else is always faster. Can we train that?') },
    { id: 'sample-chat-2', who: 'coach', at, text: t('Yes. After your next topic you train “{topic}”. I also made a card with a sentence that gets you into the conversation.', { topic }), changes: [{ what: 'added', to: topic }, { what: 'card', to: CARDS[6][1] }] },
  ];
}

/** The same shape as a backup file, with every date counted back from now. */
export function sampleBackup(now = Date.now()) {
  const evening = new Date(now - 4 * HOUR); evening.setHours(19, 0, 0, 0); // the study day ends at four in the morning
  // Seven in the evening, but never in the future.
  const at = (daysAgo: number, minutes = 0) => Math.min(evening.getTime(), now - 2 * HOUR) - daysAgo * DAY + minutes * 60_000, old = { deleted_at: null };
  const row = (id: string, created: number) => ({ id: `sample-${id}`, created_at: created, updated_at: created, ...old });
  const talks = TALKS.map(([days, unit, drill, wpm, pauses, transcript, feedback]) => ({ days, unit, drill, pauses, transcript, feedback, seconds: Math.round(transcript.split(/\s+/).length / wpm * 60) }));
  const sessions = talks.filter(t => !EXTRA.includes(t.days)).map((t, i) => {
    const { created_at, ...rest } = row(`session-${i}`, at(t.days, 30));
    return { ...rest, plan_id: 'sample-plan', unit: t.unit, step: 0, drill: t.drill, short: 0, minutes: JSON.stringify(blockMinutes(30, false)), done: JSON.stringify({ recall: 3, listen: 9, speak: 13, keep: 2 }), started_at: at(t.days), finished_at: created_at };
  });
  const session = (days: number) => sessions.find(s => s.started_at === at(days))?.id ?? null;
  return {
    format: 'learnwithyouragent' as const, version: 1 as const, device: 'sample', at: now,
    tables: {
      kv: [{ id: 'profile', body: JSON.stringify(SAMPLE_PROFILE), updated_at: at(41), ...old }],
      plans: [{ ...row('plan', at(41)), id: 'sample-plan', body: JSON.stringify(PLAN) }],
      topics: [], clips: [], sessions,
      talks: [
        ...talks.map((t, i) => ({
          ...row(`talk-${i}`, at(t.days, 20)), topic_id: PLAN.units[t.unit].topicId, session_id: session(t.days), mode: t.drill, prompt: PLAN.units[t.unit].outcome, round: 1,
          seconds: t.seconds, spoken: Math.round(t.seconds * (0.62 + (40 - t.days) * 0.006)), pauses: t.pauses, transcript: t.transcript, audio: null, feedback: t.feedback ? JSON.stringify(t.feedback) : null,
        })),
        // Shadowing counts as speaking too, but it is not kept as a talk.
        ...talks.map((t, i) => { const seconds = 150 + (40 - t.days) * 7; return { ...row(`shadow-${i}`, at(t.days, 10)), topic_id: PLAN.units[t.unit].topicId, session_id: session(t.days), mode: 'shadow', prompt: 'Lines from the lesson', round: 1, seconds, spoken: Math.round(seconds * 0.8), pauses: 0, transcript: '', audio: null, feedback: null }; }),
      ],
      cards: CARDS.map(([front, back, inDays, stability, reps, said = ''], i) => {
        const made = at(reps ? 36 - i * 2 : 0, 25 + i), known = reps > 0;
        return { ...row(`card-${i}`, made), kind: 'say', front, hint: makeGap(back), back, note: '', said, deck: '', topic_id: i > 8 ? 'incidents' : 'stand-ups', source: said ? 'talk' : 'lesson', state: known ? 2 : 0, due: known ? at(-inDays) - 9 * HOUR : made, stability, difficulty: known ? 5 : 0, reps, lapses: 0, step: 0, days: Math.round(stability), last_review: known ? at(Math.max(1, stability - inDays)) : null, suspended: 0 };
      }),
      reviews: [],
    },
  };
}
