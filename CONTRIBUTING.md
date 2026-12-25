# Contributing

Thank you for helping. You do not need perfect English or a big idea. A clearer sentence in a lesson is a good first change.

## The easiest ways to help

- **Fix a lesson.** Open [`packs/english-for-software-engineers/pack.json`](packs/english-for-software-engineers/pack.json). An AI agent wrote these lessons, so please correct anything that is wrong or that nobody would say.
- **Write a pack** for another job or language. No code needed: [Writing a pack](docs/writing-a-pack.md).
- **Try it** on macOS, Linux, a phone or with Claude Code, and tell us what happened. The README lists what is not tested yet.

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

Before you open a pull request:

```powershell
npm run check
```

```powershell
npm test
```

## Where things are

| Folder | What is inside |
|---|---|
| `src/shared` | Types, text and timing rules used by both sides. Start with `schema.ts` |
| `src/server` | The local server: data, plan, cards, Anki, voice, videos, sync |
| `src/server/agent` | `index.ts` starts the agents, `prompts.ts` holds every instruction they get |
| `src/web` | The app: `screens` are pages, `components` are the parts they share |
| `src/web/cast` | The characters in the lessons. `acting.ts` decides what they do, `Cartoon.tsx` and `Theatre.tsx` draw it |
| `packs` | Subjects, lessons and their audio |
| `test` | Tests, with Node's own test runner |

Node.js runs the TypeScript files directly, so there is no build step for the server. That is why imports end in `.ts`, and why `enum` and `namespace` are not used.

## Adding an agent

An agent is one object in `src/server/agent/index.ts`: how to find it, how to know it is signed in, and how to ask it a question and get JSON back. Rules:

1. Start the official program, unmodified, with the person's own login.
2. Never read, ask for or store a password, token or key.
3. Switch off its tools, and start it in the empty folder from `paths.agent`.

## Adding a picture, a colleague or a style

- **A picture** is a name in `src/shared/pictures.ts` and a drawing in `src/web/cast/art.ts`. The cartoon and the 3D style both use that one drawing.
- **A colleague** is one line in `src/web/cast/people.ts`. If a test then says that two lessons in a row have the same one, change the number at the end of that file.
- **A style** is a name in `LOOKS` (`src/shared/schema.ts`) and a component that draws what `acting.ts` says. It must be able to draw any moment on its own, because videos are made picture by picture.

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
