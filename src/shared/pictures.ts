// Which picture stands for an idea. Agents can name one for each item of a scene; for older lessons the words decide.
import type { Scene } from './schema.ts';

export const PICTURES = [
  'person', 'people', 'laptop', 'server', 'database', 'doc', 'mail', 'search', 'code', 'bug', 'check', 'warning', 'clock', 'calendar', 'question', 'bubble',
  'bulb', 'gear', 'target', 'scale', 'coin', 'chart', 'lock', 'flag', 'path', 'branch', 'blocks', 'colors', 'loop', 'spark',
] as const;
export type Picture = (typeof PICTURES)[number];

/** The first line that matches wins, so the clearest words come first. */
const WORDS: [Picture, RegExp][] = [
  ['database', /\b(databases?|data|cache|caching|storage|stored?|sql|tables?)\b/],
  ['warning', /\b(wrong|missed|won.?t|doesn.?t)\b/],
  ['bug', /\b(bugs?|errors?|fail(s|ed|ure|ures)?|broke|broken|crash(es|ed)?|incidents?|outages?)\b/],
  ['lock', /\b(access|private|privacy|secur\w*|permissions?|log-?in|passwords?|auth\w*|secrets?)\b/],
  ['scale', /\b(trade-?offs?|compare|versus|balance|benefit and limit|fit and limits)\b/],
  ['coin', /\b(costs?|price|budget|money|paid|pay|expensive|cheap(er)?)\b/],
  ['colors', /\b(colou?rs?|tokens?|theme|palette)\b/],
  ['target', /\bgoals?\b/],
  ['flag', /^flag\b/],
  ['blocks', /\b(components?|reus\w*|modules?|building blocks?)\b/],
  ['loop', /\b(loops?|repeat\w*|again)\b/],
  ['gear', /\b(tools?|automat\w*)\b/],
  ['laptop', /\bclient (sends|requests?|app)\b|\b(browser|screens?|frontend|navigation|field)\b/],
  ['search', /\b(search\w*|find(s|ing)?|look|logs?|retriev\w*|cause|investigat\w*)\b/],
  ['question', /\b(asks?|questions?|clarif\w*|gap)\b|^(could|can|should) .*\?$/],
  ['calendar', /\b(deadlines?|days?|weeks?|dates?|plan(s|ned)?|schedul\w*|sprints?|yesterday|tomorrow|before)\b/],
  ['mail', /\b(sends?|sent|emails?|messages?|repl(y|ies)|responses?|notif\w*|follow-ups?|updates?)\b/],
  ['spark', /\b(ai|models?|agents?|llms?|prompts?)\b/],
  ['code', /\b(code|functions?|class(es)?|script|refactor\w*|syntax)\b/],
  ['server', /\b(servers?|api|services?|backend|production|deploy\w*|cloud|cluster|calls?)\b/],
  ['branch', /\b(options?|choos\w*|choices?|branch\w*|merge\w*|pull request|alternatives?|depends?|decid\w*|vary)\b/],
  ['clock', /\b(time|timeline|minutes?|seconds?|hours?|pause|wait|faster|slow(er)?|quick(ly)?|when|now|range|estimates?)\b/],
  ['doc', /\b(rules?|inputs?|requirements?)\b/],
  ['check', /\b(done|works|still work|checks?|tests?|pass(es|ed)?|confirm\w*|finished|normal|fresh|easy|approved?|recommend)\b/],
  ['warning', /\b(risks?|block(s|ed|ers?)?|concerns?|worr\w*|problems?|issues?|limits?|careful|challenge)\b/],
  ['chart', /\b(results?|proof|metrics?|scales?|load|gain|benefits?|evidence|percent|growth|impact|numbers?|value)\b/],
  ['people', /\b(teams?|people|they|them|someone|help(s|ed)?|affected|shared?|situations?|customers?|support|everyone)\b/],
  ['person', /\b(users?|clients?|owner|listener|a name|who|interviewer|manager|partner)\b/],
  ['target', /\b(purpose|matters?|needs?|outcomes?|spot|focus|priorit\w*|point|must)\b/],
  ['bulb', /\blearn\w*/],
  ['gear', /\b(actions?|fix(es|ed)?|chang(e|es|ed)|worked on|settings?|config\w*|tasks?|does|did)\b/],
  ['laptop', /\b(client|apps?|page|see)\b/],
  ['blocks', /\b(parts?|chunks?|design|buttons?|spacing|system|pieces?|architecture)\b/],
  ['doc', /\b(docs?|documents?|text|notes?|sources?|context|examples?|lists?|tickets?|knowledge|information|facts?|size)\b/],
  ['bulb', /\b(reasons?|ideas?|explain\w*|understand\w*|effect|assum\w*|insight|why)\b/],
  ['loop', /\b(continue|iterat\w*|adjust\w*|restore|stop)\b/],
  ['flag', /\b(starts?|finish|milestones?|end|first|floor)\b/],
  ['path', /\b(next|path|steps?|order|trace|route|pipeline|map|zoom|move)\b/],
  ['bubble', /\b(say|says|said|tell|talk\w*|speak\w*|sentences?|views?|answers?|thank|heard|invite|comments?)\b/],
  ['question', /\?$/],
];

const known = new Set<string>(PICTURES);
/** `i` counts the left column first, then the right one. */
export function pictureFor(scene: Scene, i: number): Picture | null {
  const named = scene.pictures?.[i];
  if (named !== undefined && (named === '' || known.has(named))) return (named || null) as Picture | null;
  const words = ([...scene.items, ...scene.right][i] ?? '').toLowerCase().replaceAll('’', "'");
  return WORDS.find(([, w]) => w.test(words))?.[0] ?? null;
}
