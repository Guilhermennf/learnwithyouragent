# Contributing

Thank you for helping. You do not need perfect English or a big idea. A clearer sentence in a lesson is a good first change.

## The easiest ways to help

- **Fix a lesson.** Open [`packs/english-for-software-engineers/pack.json`](packs/english-for-software-engineers/pack.json). An AI agent wrote these lessons, so please correct anything that is wrong or that nobody would say.
- **Write a pack** for another job or language. No code needed: [Writing a pack](docs/writing-a-pack.md).
- **Try it** on a Mac, on Linux or on a phone, and tell us what happened. The README lists what nobody tried yet.
- **Suggest a talk** for the quality test, with mistakes that are typical for your native language. Write it in an issue. We ask the agents about it and update the numbers. The talks we have: [`evals/talks.json`](evals/talks.json).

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

The website, with the same app inside the page:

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

## Where things are

| Folder | What is inside |
|---|---|
| `src/shared` | Types, text and timing rules used by every part. Start with `schema.ts` |
| `src/core` | The app without screens: routes, plan, cards, backup, agents. `prompts.ts` holds every instruction an agent gets. **No Node.js here**, because the website runs this code too |
| `src/server` | What only a computer can do: files, Claude Code and Codex, voice, videos, sync, the phone link |
| `src/web` | The screens: `screens` are pages, `components` are the parts they share |
| `src/web/local` | The website: the core inside the page, SQLite in the browser, OpenRouter |
| `src/web/cast` | The characters in the lessons. `acting.ts` decides what they do, `Cartoon.tsx` and `Theatre.tsx` draw it |
| `packs` | Subjects, lessons and their audio |
| `test`, `e2e` | Tests, with Node's own test runner |
| `evals` | The quality test: invented talks, saved answers, and the code that counts |
| `demo` | The two demo videos: the words, the voices and the pictures |

[How it is built](docs/architecture.md) explains the decisions behind this.

Node.js runs the TypeScript files directly, so there is no build step for the server. That is why imports end in `.ts`, and why `enum` and `namespace` are not used.

## Adding an agent

An agent is one object: how to find it, how to know it is signed in, and how to ask it a question and get JSON back. Programs on the computer are in `src/server/agent/programs.ts`, services for the website in `src/web/local/openrouter.ts`. Rules:

1. Start the official program, unmodified, with the person's own login.
2. Never read, ask for or store a password, token or key. The only exception is the website: a key that a service gives to the page after the person said yes may stay in the memory of that page. It is never saved, logged or put in an address.
3. Switch off its tools, and start it in the empty folder from `paths.agent`.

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

## Changing the demo videos

`npm run demo` draws both videos picture by picture, with the same parts that draw the app. It needs the natural voice (`npm run voice`) and ffmpeg. The words are in `demo/script.ts`, and the pictures follow the voice. To use your own voice for a line, save a recording as `demo/voice/<name of the line>.wav`.

## What we say yes to

Every change should help somebody **speak more or speak more clearly**. Before you add a feature, check if it can replace something that is already there.

- **No streaks, points or guilt.** Missing a day costs nothing.
- **The learner's data stays with the learner.** Nothing new leaves the computer without a clear choice, and the README table lists it.
- **Blue is the app and its coach. Red is your own voice, and nothing else.** A button that removes something is grey, a problem is yellow.
- **Light and dark.** Every colour is one `light-dark()` value at the top of `src/web/styles/base.css`. `test/contrast.test.ts` checks that text can be read on it.
- **It must work with a keyboard, a screen reader and a small phone**, in light and dark.
- **Words in the app are short and plain.** Many people here read English as a second language.
- Few dependencies. Explain a new one in the pull request.

## Reporting a problem

Tell us what you did, what you expected and what happened, with your system, browser and agent. **Do not attach your backup file, your Anki file or your recordings.** They contain your personal data.

Found a security problem? Please use GitHub's private vulnerability report instead of a public issue.
