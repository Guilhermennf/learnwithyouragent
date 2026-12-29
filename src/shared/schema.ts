// Every shape that crosses a boundary (agent -> server -> browser -> disk) is defined here once.
// Agent-facing schemas keep all fields required and avoid unions, because the strict JSON modes
// of the different agent CLIs only agree on that subset.
import { z } from 'zod';
import { PICTURES } from './pictures.ts';

/* ---------- learner ---------- */

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;
/** What somebody learns a language for. A plan starts from here. */
export const PURPOSES = ['software', 'interview', 'work', 'travel', 'daily', 'exam'] as const;
export type Purpose = (typeof PURPOSES)[number];
export const STRUGGLES = ['freeze', 'mistakes', 'structure', 'pronunciation', 'vocabulary', 'listening'] as const;

const Language = z.object({ code: z.string().min(2).max(20), name: z.string().min(1).max(40) });

export const ProfileSchema = z.object({
  /** only older profiles have one. Today the language and the purposes say the same */
  subject: z.string().trim().max(120).default(''),
  /** the ready-made lessons that fit. The app finds them itself, see packFor in core/topics.ts */
  packId: z.string().max(80).default(''),
  target: Language,
  native: Language,
  level: z.enum(LEVELS),
  purposes: z.array(z.enum(PURPOSES)).max(6).default([]),
  /** the language of tips, corrections and instructions. What the learner says and hears is always in the target language */
  explain: z.enum(['native', 'target']).default('target'),
  struggles: z.array(z.enum(STRUGGLES)).max(6),
  /** what the learner wants, and where they get stuck, in their own words */
  goal: z.string().trim().max(600),
  stuck: z.string().trim().max(600).default(''),
  role: z.string().trim().max(200).default(''),
  topics: z.array(z.string().trim().min(1).max(120)).max(20),
  minutes: z.number().int().min(10).max(60),
  sessionsPerUnit: z.number().int().min(3).max(7),
});
export type Profile = z.infer<typeof ProfileSchema>;

/* ---------- content an agent can write ---------- */

export const SCENE_KINDS = ['title', 'points', 'flow', 'compare', 'code', 'quote', 'recap'] as const;

/** What still reads well on a phone: how many lines, and how many letters in the whole scene. */
const ROOM: Record<(typeof SCENE_KINDS)[number], [lines: number, letters: number]> = { title: [4, 200], points: [6, 320], flow: [6, 200], compare: [6, 340], code: [10, 520], quote: [3, 260], recap: [6, 320] };

export const SceneSchema = z.object({
  kind: z.enum(SCENE_KINDS),
  heading: z.string().max(140),
  items: z.array(z.string().max(160)).max(12).describe('Bullets, flow steps, code lines, or the left column of a compare scene'),
  right: z.array(z.string().max(160)).max(6).describe('Right column of a compare scene, otherwise empty'),
  labels: z.array(z.string().max(40)).max(2).describe('Two column titles for compare, otherwise empty'),
  say: z.string().min(1).max(700).describe('What the narrator says during this scene'),
  pictures: z.array(z.string().max(20)).max(12).default([]).describe(`One picture for each item, and then for each line of "right". Use only these names, or "" when none fits: ${PICTURES.join(', ')}`),
}).superRefine((s, ctx) => {
  const [lines, letters] = ROOM[s.kind], used = [s.heading, ...s.items, ...s.right].join('').length;
  if (Math.max(s.items.length, s.right.length) > lines || used > letters) ctx.addIssue({ code: 'custom', message: `Too much on screen for one "${s.kind}" scene. Use at most ${lines} lines and ${letters} letters in total, and let the narrator say the rest.` });
});
export type Scene = z.input<typeof SceneSchema>; // input, because older lessons have no pictures

export const PhraseSchema = z.object({
  situation: z.string().min(1).max(200),
  gap: z.string().max(260).describe('The same sentence with its key words replaced by ____'),
  text: z.string().min(1).max(260),
  tip: z.string().max(200),
});
export type Phrase = z.infer<typeof PhraseSchema>;

export const TalkTaskSchema = z.object({
  prompt: z.string().min(1).max(400),
  points: z.array(z.string().max(120)).max(6),
  seconds: z.number().int().min(20).max(300),
});
export type TalkTask = z.infer<typeof TalkTaskSchema>;

export const RoleplaySchema = z.object({
  scenario: z.string().min(1).max(400),
  partner: z.string().min(1).max(120),
  opening: z.string().min(1).max(300),
  goals: z.array(z.string().max(140)).max(5),
});
export type Roleplay = z.infer<typeof RoleplaySchema>;

export const LessonSchema = z.object({
  title: z.string().min(1).max(120),
  outcome: z.string().min(1).max(200),
  scenes: z.array(SceneSchema).min(3).max(10),
  phrases: z.array(PhraseSchema).min(3).max(10),
  talk: TalkTaskSchema,
  roleplay: RoleplaySchema,
  followUps: z.array(z.string().max(240)).max(6),
});
export type Lesson = z.input<typeof LessonSchema>;

export const FIX_KINDS = ['grammar', 'word choice', 'clarity', 'natural phrasing', 'tone'] as const;

export const FeedbackSchema = z.object({
  headline: z.string().min(1).max(240),
  worked: z.array(z.string().max(300)).max(3),
  structure: z.string().max(400),
  fixes: z.array(z.object({
    said: z.string().max(400),
    better: z.string().min(1).max(400),
    why: z.string().max(300),
    kind: z.enum(FIX_KINDS),
    situation: z.string().max(200).describe('When you would say it, without giving the sentence away'),
    gap: z.string().max(400).describe('The better sentence with its key words replaced by ____'),
  })).max(6),
  /** what speech recognition got wrong. The learner said it right */
  misheard: z.array(z.object({ heard: z.string().max(120), meant: z.string().max(120) })).max(12).default([]),
  improved: z.string().max(4000),
  next: z.string().max(240),
});
export type Feedback = z.infer<typeof FeedbackSchema>;

export const PlanDraftSchema = z.object({
  summary: z.string().min(1).max(600),
  focus: z.array(z.object({ name: z.string().max(60), why: z.string().max(240) })).min(1).max(3),
  units: z.array(z.object({
    topicId: z.string().max(80).describe('Id from the list of topics, or empty for a new topic'),
    title: z.string().min(1).max(120),
    why: z.string().max(240),
    outcome: z.string().max(200),
  })).min(1).max(8),
});
export type PlanDraft = z.infer<typeof PlanDraftSchema>;
/** The first questions can be answered in one's own words. Then the AI that writes the plan also says what those words mean for the app. */
export const PlanAnswerSchema = PlanDraftSchema.extend({
  purposes: z.array(z.enum(PURPOSES)).max(6).default([]).describe('What the learner needs the language for, as far as they said it'),
  struggles: z.array(z.enum(STRUGGLES)).max(6).default([]).describe('What makes speaking hard for the learner, as far as they said it'),
});

/** What an AI writes into a file after it asked the first questions for the app. The instructions for it are setupGuide in core/prompts.ts. */
const { purposes, goal, struggles, stuck, role, topics, minutes } = ProfileSchema.shape, Spoken = Language.extend({ code: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i, 'Use a language code such as pt-BR') });
export const AnswersSchema = z.strictObject({
  native: Spoken, target: Spoken, level: z.enum(LEVELS), purposes, goal, struggles: struggles.default([]), stuck, role, topics: topics.default([]), minutes: minutes.default(20),
  explain: z.enum(['native', 'target']).optional(),
  /** which AI works inside the app */
  agent: z.enum(['auto', 'claude', 'codex']).default('auto'),
  /** whether an icon on the desktop opens the app */
  icon: z.boolean().default(true),
  plan: PlanDraftSchema.optional(),
});
export type Answers = z.infer<typeof AnswersSchema>;

/** What the learner can change in the chat, next to the topics and the cards. The first eight are answers to the first questions, the last one is a setting. */
export const CHAT_ANSWERS = { goal, stuck, role, level: z.enum(LEVELS), explain: z.enum(['native', 'target']), minutes: z.coerce.number().pipe(minutes), sessionsPerUnit: z.coerce.number().pipe(ProfileSchema.shape.sessionsPerUnit), newPerDay: z.coerce.number().int().min(0).max(50) };
export type ChatAnswerName = keyof typeof CHAT_ANSWERS;
/** What the AI says in the chat. It changes something only by filling a list, and an empty list leaves things as they are. A topic that it forgets to name stays. */
export const ChatAnswerSchema = z.object({
  say: z.string().min(1).max(2400),
  units: z.array(z.object({
    topicId: z.string().max(80).describe('Id of a topic that the app has, or empty for a new one'),
    title: z.string().max(120), why: z.string().max(240), outcome: z.string().max(200),
    notes: z.string().max(3000).describe('For a new topic: what the learner told about it. The lesson is written from this'),
  })).max(24).describe('What comes next, in this order. A planned topic that is not here stays after these'),
  remove: z.array(z.string().min(1).max(80)).max(24).describe('Ids of planned topics that leave the plan'),
  focus: z.array(z.object({ name: z.string().min(1).max(60), why: z.string().max(240) })).max(3),
  cards: z.array(PhraseSchema).max(10),
  answers: z.array(z.object({ name: z.enum(Object.keys(CHAT_ANSWERS) as [ChatAnswerName, ...ChatAnswerName[]]), value: z.string().max(600) })).max(8),
}).superRefine((a, ctx) => {
  a.answers.forEach(({ name, value }, i) => { const r = CHAT_ANSWERS[name].safeParse(value); if (!r.success) ctx.addIssue({ code: 'custom', path: ['answers', i, 'value'], message: `This does not fit "${name}": ${r.error.issues[0].message}` }); });
  a.units.forEach((u, i) => { if (!u.topicId.trim() && !u.title.trim()) ctx.addIssue({ code: 'custom', path: ['units', i], message: 'A new topic needs a title.' }); });
});
export type ChatAnswer = z.infer<typeof ChatAnswerSchema>;

export const CardDraftsSchema = z.object({ cards: z.array(PhraseSchema).max(12) });
export const TurnSchema = z.object({ say: z.string().min(1).max(500), done: z.boolean() });
export const QueriesSchema = z.object({ queries: z.array(z.string().min(2).max(120)).min(1).max(4) });
export const PicksSchema = z.object({
  picks: z.array(z.object({ id: z.string().max(20), why: z.string().max(240), focus: z.string().max(200) })).max(4),
});

/* ---------- packs ---------- */

export const TopicSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  group: z.string().max(60),
  outcome: z.string().max(200),
  /** which kind of learner needs it first. Without one it suits every learner of the pack */
  purpose: z.enum(PURPOSES).optional(),
  lesson: LessonSchema.nullable(),
});
export const PackSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  target: Language,
  /** the learners it is made for */
  purposes: z.array(z.enum(PURPOSES)).default([]),
  voice: z.string(),
  topics: z.array(TopicSchema).min(1),
});
export type Pack = z.infer<typeof PackSchema>;

/* ---------- what the browser receives ---------- */

export type Topic = {
  id: string; title: string; group: string; outcome: string; notes: string;
  source: 'pack' | 'plan' | 'you' | 'agent'; lesson: Lesson | null; lessonBy: string | null;
};
export type PlanUnit = PlanDraft['units'][number] & {
  /** The learner put it aside before its end. It stays in the list, because its sessions point to it by its place, but no screen shows it. */ left?: boolean;
  /** what was already done of a topic that comes back later */ before?: Drill[];
};
export type Plan = Omit<PlanDraft, 'units'> & { id: string; createdAt: number; madeBy: string; units: PlanUnit[] };

/** One line of "what changed" under an answer: a topic, a sentence, a habit, or one of the answers. */
export type ChatChange = { what: 'added' | 'removed' | 'order' | 'focus' | 'card' | ChatAnswerName; from?: string; to?: string };
export type ChatMessage = { id: string; who: 'you' | 'coach'; text: string; at: number; changes?: ChatChange[]; /** the learner took the changes back */ undone?: boolean };
export type Chat = { messages: ChatMessage[]; /** the message whose changes can still be taken back */ undo: string | null };

export type Card = {
  id: string; kind: 'say' | 'basic' | 'cloze'; front: string; hint: string; back: string; note: string; said: string;
  deck: string; topicId: string | null; source: string; state: number; due: number; stability: number; difficulty: number;
  reps: number; lapses: number; suspended: boolean; createdAt: number;
};
export type QueueCard = Card & { next: [string, string, string, string] };

export const DRILLS = ['talk', 'respond', 'roleplay', '432', 'write', 'human', 'anchor'] as const;
export type Drill = (typeof DRILLS)[number];
export const BLOCKS = ['recall', 'listen', 'speak', 'keep'] as const;
export type Block = (typeof BLOCKS)[number];

export type Session = {
  id: string; planId: string; unit: number; step: number; drill: Drill; short: boolean;
  minutes: Record<Block, number>; done: Partial<Record<Block, number>>; startedAt: number; finishedAt: number | null;
};

export type Talk = {
  id: string; topicId: string | null; sessionId: string | null; mode: Drill | 'free'; prompt: string; round: number;
  seconds: number; spoken: number; wpm: number; pauses: number; transcript: string; hasAudio: boolean;
  feedback: Feedback | null; createdAt: number;
};

export type Segment = { start: number; end: number; text: string };
export type Clip = {
  id: string; videoId: string; title: string; channel: string; seconds: number; topicId: string | null;
  why: string; focus: string; segments: Segment[]; loopStart: number; loopEnd: number; createdAt: number;
};

export type AgentStatus = {
  id: string; label: string; state: 'ready' | 'signed-out' | 'missing'; detail: string; /** where to get it, when it is missing */ help?: string;
  /** signing in opens a page of the service. Without this it opens a window of the program */ page?: boolean;
  /** missing, but one button installs it */ install?: boolean;
  /** connected inside this app, so it can also be disconnected here */ connected?: boolean;
  /** the page on which the learner sees how much of the plan is left */ usage?: string;
};
/** The app on a phone: an address for this computer, and the devices that may use it. */
export type LinkProgram = { id: string; label: string; about: string; /** what the learner does on the phone */ phone: string; /** where to get it */ site: string; found: boolean; /** strangers can open the address, but not the app behind it */ public: boolean };
export type PhoneLink = { state: 'off' | 'starting' | 'on'; program?: string; url?: string; note?: string; /** a page where the learner has to agree to something */ allow?: string; error?: string; hint?: string };
export type PhoneInfo = { programs: LinkProgram[]; link: PhoneLink; /** works once */ invite: { url: string; code: string; until: number } | null; devices: { id: string; name: string; addedAt: number; seenAt: number }[] };
/** How lessons look: only words, or with characters. */
export const LOOKS = ['text', 'cartoon', '3d'] as const;
export type Look = (typeof LOOKS)[number];
export type Settings = {
  look: Look; agent: string; model: string; voice: string; rate: number; newPerDay: number; retention: number; transcriber: 'auto' | 'browser' | 'local' | 'type'; syncDir: string;
};
export type AgentJob = 'plan' | 'lesson' | 'cards' | 'feedback' | 'roleplay' | 'videos' | 'chat';
export type Job = {
  id: string; label: string; status: 'running' | 'paste' | 'done' | 'error'; agent: string; startedAt: number;
  prompt?: string; note?: string; result?: unknown; error?: string; hint?: string; /** the agent whose sign-in would solve the error */ signIn?: string;
};
/** What one kind of request took in the last weeks, per agent. Numbers only: the log never holds what was said. */
export type AgentUse = { job: AgentJob; agent: string; model: string; requests: number; /** ended with an answer the app could use */ good: number; /** and needed no second try */ first: number; /** a typical request */ seconds: number; tokens: number | null };
/** One limit of the learner's plan, in the numbers of the service itself. */
export type Limit = { /** how much of it is gone, 0 to 100 */ used: number; /** how long it counts, which is also its name. Null: until somebody changes it */ minutes: number | null; /** when it starts again */ resets: number | null; /** it counts one model and no other */ only?: string };
export type Count = { requests: number; tokens: number };
/** What the AI in use has used up. The app counts the tokens of its own requests. The limits also hold what the learner did elsewhere, and not every service tells them. */
export type Usage = { agent: string; label: string; limits: Limit[]; today: Count; week: Count; /** the page of the service that shows more */ page?: string; /** in how many milliseconds it is worth asking again */ again: number };
export type VoiceStatus = { speech: boolean; transcribe: boolean; loading: boolean; /** while the natural voice installs; `part` goes from 0 to 1 */ install?: { step: string; part: number }; problem?: { message: string; hint: string } };

/** The version that runs here, and the newer one that GitHub has. */
export type UpdateStatus = {
  version: string; /** whether the app may ask GitHub once a day */ daily: boolean; /** when it asked the last time */ asked: number | null;
  next: { version: string; page: string; /** the app can do it by itself */ button: boolean; /** what somebody types where it cannot */ command?: string } | null;
  going?: { step: string; part: number }; problem?: { message: string; hint: string };
};

export type AppState = {
  /** where the app runs: on the learner's computer, or as a demo inside the website */ on: 'computer' | 'demo';
  profile: Profile | null; plan: Plan | null; settings: Settings; voice: VoiceStatus;
  agent: AgentStatus | null; session: Session | null; next: { unit: number; step: number; steps: number; drill: Drill; topicId: string; title: string } | null;
  due: number; fresh: number; week: { minutes: number; sessions: number; days: boolean[] };
};
