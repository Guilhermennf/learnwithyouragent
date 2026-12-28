# Contributing

Thank you for helping. You do not need perfect English or a big idea. A clearer sentence in a lesson is a good first change.

## The easiest ways to help

- **Fix a translation.** Open the file of your language in [`locales`](locales) and change the sentence on the right side. An AI wrote these files, so please correct what nobody would say.
- **Add your language.** See [below](#adding-a-language).
- **Fix a lesson.** Open [`packs/english-for-software-engineers/pack.json`](packs/english-for-software-engineers/pack.json). An AI wrote these lessons too.
- **Write a pack** for another job or language. No code needed: [Writing a pack](docs/writing-a-pack.md).
- **Try it** on a Mac, on Linux or with another AI, and tell us what happened. The README lists what nobody tried yet.
- **Suggest a talk** for the quality test, with mistakes that are typical for your native language. Write it in an issue. We ask the AIs about it and update the numbers. The talks we have: [`evals/talks.json`](evals/talks.json).

## Run it

```powershell
npm install
```

```powershell
npm run dev
```

The page updates while you edit. Use a second data folder, so you do not mix tests with your own progress:

```powershell
$env:LEARNWITHYOURAGENT_HOME = "$HOME\.learnwithyouragent-dev"; npm run dev
```

On macOS and Linux: `LEARNWITHYOURAGENT_HOME=~/.learnwithyouragent-dev npm run dev`

The website, with the demo inside:

```powershell
npm run site; npm run site:look
```

Before you open a pull request:

```powershell
npm run check
```

```powershell
npm test
```

`npm run test:e2e` also uses the finished website and the start files like a person. It takes a minute. GitHub runs everything on Windows, macOS and Linux.

`npm run release` makes the files that people download, for the system you are on. A version goes online when a tag like `v0.3.0` is pushed: GitHub runs all tests on every system, builds the files, starts each one, and only then puts them on the release page. The website links to the latest release, so push the tag first.

## Where things are

| Folder | What is inside |
|---|---|
| `src/shared` | Types, text, languages and timing rules used by every part. Start with `schema.ts` |
| `src/core` | The app without screens: routes, plan, cards, backup, AI requests. `prompts.ts` holds every instruction an AI gets. **No Node.js here**, because the demo on the website runs this code too |
| `src/server` | What only a computer can do: files, voice, videos, sync, the phone link. `agent` has every way to reach an AI |
| `src/web` | The screens: `screens` are pages, `components` are the parts they share |
| `src/web/local` | The website: the page, and the demo with the core and SQLite inside |
| `src/web/cast` | The characters in the lessons. `acting.ts` decides what they do, `Cartoon.tsx` and `Theatre.tsx` draw it |
| `locales` | The app in other languages, one file for each |
| `packs` | Subjects, lessons and their audio |
| `test`, `e2e` | Tests, with Node's own test runner |
| `evals` | The quality test: invented talks, saved answers, and the code that counts |
| `demo` | The film: the words, the voices and the pictures |

[How it is built](docs/architecture.md) explains the decisions behind this.

The prompt that people give to their own AI is in `src/shared/request.ts`. What the app then tells that AI is `setupGuide` in `src/core/prompts.ts`: see it with `node src/server/cli.ts setup`. `README.md` shows the same prompt, and a test compares the two.

While you work, Node.js runs the TypeScript files directly. That is why imports end in `.ts`, and why `enum` and `namespace` are not used.

## Words on the screen

Every sentence goes through `t()`, and the English sentence is its own key:

```tsx
<Button>{t('Start session')}</Button>
<p>{t('Topic {n} of {all}', { n: 2, all: 4 })}</p>
```

A number that changes a word is called `count`, and the sentence needs a line in `PLURALS` ([`src/shared/i18n.ts`](src/shared/i18n.ts)). A sentence in a list outside a component is marked with `later()`.

`npm run texts -- pt` adds new sentences to the Portuguese file, empty, and removes the ones that nobody uses anymore. A sentence without a translation appears in English, and `npm test` fails until every language has it. It is fine to let an AI write the first version.

In the styles, write `inline-start` and `inline-end` and not `left` and `right`, because Arabic runs the other way.

## Adding a language

1. Add one line to `LOCALES` in [`src/shared/i18n.ts`](src/shared/i18n.ts), for example `{ code: 'it', name: 'Italiano' }`.
2. Run `npm run texts -- it`. This writes `locales/it.json` with every sentence, empty.
3. Fill it in. Words in `{braces}` and marks like `<b>` stay as they are. Keys that end in `_one`, `_few` or `_other` are the same sentence for different numbers. Talk to people like a friendly teacher, in short sentences.
4. Look at it with `npm run dev`, also on a narrow window: longer words must not be cut. Then run `npm test`.

Please only send a language that you speak well.

## Adding an AI

- **A service with a key** is one line in [`src/shared/services.ts`](src/shared/services.ts), if it understands the same requests as OpenAI.
- **A program on the computer** is one object in `src/server/agent/programs.ts`: how to find it, how to know it is signed in, and how to ask it a question and get JSON back.

Rules:

1. Start the official program, unmodified, with the person's own login. Never read that login.
2. Switch off its tools, and start it in the empty folder from `paths.agent`.
3. A key or a sign-in only lives in the file of `src/server/agent/vault.ts`. It never goes into the database, a backup, a log, an address or an answer to a page, and only the service it belongs to gets it.
4. Say on the screen what it costs, and whether the service may learn from what people say.

## Changing an instruction

Instructions are in `src/core/prompts.ts`. A small change can fix one talk and break another, so measure it. Try it on a few talks first:

```powershell
npm run eval -- claude --talks=rag,correct-question
```

When you are happy, ask about all of them (20 requests of your own plan) and put the new table in your pull request:

```powershell
npm run eval -- claude --fresh
```

## Adding a picture, a colleague or a style

- **A picture** is a name in `src/shared/pictures.ts` and a drawing in `src/web/cast/art.ts`. The cartoon and the 3D style both use that one drawing.
- **A colleague** is one line in `src/web/cast/people.ts`. If a test then says that two lessons in a row have the same one, change the number at the end of that file.
- **A style** is a name in `LOOKS` (`src/shared/schema.ts`) and a component that draws what `acting.ts` says. It must be able to draw any moment on its own, because videos are made picture by picture.

## Changing the film

`npm run demo` draws the film picture by picture, with the same parts that draw the app: wide for the website, and tall for social networks. It needs the natural voice (`npm run voice`) and ffmpeg. The words are in `demo/script.ts`, in English and Portuguese, and the pictures follow the voice. To use your own voice for a line, save a recording as `demo/voice/<name of the line>.wav`, or as `demo/voice/pt/<name of the line>.wav` for one language. `npm run demo -- pictures` only makes the still pictures.

## What we say yes to

Every change should help somebody **speak more or speak more clearly**. Before you add a feature, check if it can replace something that is already there.

- **No streaks, points or guilt.** Missing a day costs nothing.
- **The learner's data stays with the learner.** Nothing new leaves the computer without a clear choice, and the table in the README lists it.
- **Blue is the app and its coach. Red is your own voice, and nothing else.** A button that removes something is grey, a problem is yellow.
- **Light and dark.** Every colour is one `light-dark()` value at the top of `src/web/styles/base.css`. `test/contrast.test.ts` checks that text can be read on it.
- **It must work with a keyboard, a screen reader and a small phone**, in light and dark.
- **Words in the app are short and plain.** Many people read them in their second language, and somebody has to translate each one.
- Few dependencies. Explain a new one in the pull request.

## Reporting a problem

Tell us what you did, what you expected and what happened, with your system, browser and AI. **Do not attach your backup file, your Anki file, your recordings or `connections.json`.** They contain your personal data, and the last one holds your keys.

Found a security problem? Please use GitHub's private vulnerability report instead of a public issue.
