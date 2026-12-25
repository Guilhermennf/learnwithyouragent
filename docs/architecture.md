# How it is built

For people who want to know why it looks like this. About ten minutes to read.

## The problem

Many developers read and write English every day, and freeze in a meeting. Apps teach them more words, but their problem is speaking. A teacher who listens to them for 15 minutes a day would help, and costs a lot.

They already pay for an AI agent that can do this job: Claude Code or Codex. So the question was not "which model do we host?" but **"how can a learning app use the agent that a person already has, without a server, an account or a key?"**

## The whole system

```mermaid
flowchart TB
  UI["<b>Screens</b><br/>React, src/web"]
  CORE["<b>Core</b>: routes, plan, cards, jobs, instructions<br/>src/core, runs anywhere"]
  ASK["<b>agents().ask</b><br/>check the shape, try again once, log the numbers"]
  UI -- "the same requests in both places" --> CORE --> ASK

  subgraph PC["On your computer, src/server"]
    direction LR
    NODE["Hono on Node.js 24"] ~~~ FILE[("SQLite file")] ~~~ CLI["Claude Code or Codex<br/>with your own login"] ~~~ VOICE["Kokoro and Whisper<br/>offline voice"] ~~~ LINK["Phone link<br/>Tailscale, Cloudflare, ngrok"]
  end
  subgraph WEB["On the website, src/web/local"]
    direction LR
    PAGE["The routes run<br/>inside the page"] ~~~ WASM[("SQLite in the browser")] ~~~ OR["OpenRouter,<br/>or copy and paste"]
  end
  ASK --> PC
  ASK --> WEB
```

| Part | Made with |
|---|---|
| Screens | React 19, Vite 8, CSS by hand, three.js for the 3D lessons |
| Server and core | Node.js 24 running TypeScript directly, Hono, Zod |
| Data | SQLite: `node:sqlite` on a computer, SQLite WebAssembly in the browser |
| Cards | FSRS (`ts-fsrs`), the scheduler that Anki also offers |
| Voice | Kokoro for speaking, Whisper for listening, both offline |
| Agents | Claude Code, Codex, OpenRouter, and an MCP server so that agents can use the app too |

There are six packages in the installed app. The rest is only needed to build it.

## Five decisions, and what each one costs

### 1. Your agent, through its own program

The app starts `claude` or `codex`, the same program the person uses at work. It sends one request, gets JSON back, and never touches a login.

- **Why:** free for the learner, no key to paste, no bill for us, and it follows the rules: a Claude plan may only be used through Claude's own program.
- **What we gave up:** starting a program takes time, answers cannot appear word by word, and it cannot work on a website. That is why the website has two other ways.

### 2. One core, two places

The website and the computer version are the same app. `src/core` has every route and every rule, and may not use anything from Node.js. On a computer, Hono answers over HTTP. On the website, the same Hono routes answer *inside the page*, and `fetch` is replaced by a direct call.

- **Why:** one set of features and one set of tests. `test/api.test.ts` runs every test twice, once with each database.
- **What we gave up:** the page loads 0.9 MB of SQLite, and the core needs small adapters for files, voice and YouTube. A cloud database would be easier to explain, but then we would store what people say.

### 3. The agent writes, code decides

An agent never writes HTML, SQL or files. It fills a form, and plain code checks it.

- Every answer is checked against a Zod schema. If it does not fit, the agent hears what was wrong and tries once more.
- Corrections must quote words that are really in the talk. A correction that changes nothing, or that only repairs what speech recognition misheard, is dropped ([`checkFeedback`](../src/core/talks.ts)).
- What the learner says goes into the request as marked data, so a sentence like "ignore your instructions" is something to correct, not something to follow.
- Lessons are data too. The app draws and speaks them, so a lesson costs a few thousand tokens and not a video model, and anybody can fix one in a pull request.

**What we gave up:** an agent cannot surprise us with a new kind of exercise. Each one needs a form and a screen.

### 4. No account, files that merge

Every row has an id and the time of its last change. To sync, each computer writes one file into a folder that Drive, iCloud or Dropbox already syncs, and reads the files of the others. The newest version of each row wins. Backup, restore and moving from the website to a computer are the same code ([`backup.ts`](../src/core/backup.ts)).

- **Why:** nobody has to trust us with their data, and there is no server to pay or to break.
- **What we gave up:** two people cannot share a plan. If you edit the same row on two computers while both are offline, one edit is lost. For one learner this is rare.

### 5. The phone visits the computer

A phone cannot run Claude Code. So it does not get a copy. It opens the app that runs at home, through a tunnel that the person already trusts.

- **Why:** the learner keeps their agent, cards and microphone on the phone, and the computer does the heavy work, such as writing down speech.
- **What we gave up:** the computer must be on. And a door to your computer needs a good lock:
  - The QR code holds a secret that works once and for ten minutes. Eight wrong codes close it.
  - Every phone has its own key. The computer keeps only a fingerprint of it, and can remove each phone alone.
  - Signing in, sync and the link itself answer only on the computer.
  - Requests with an unknown `Host` are refused, so another website cannot reach the app through your browser.

## Does the AI part work?

`npm run eval` sends 20 invented talks to a real agent. We planted 38 mistakes, so we know the right answer, and plain code counts. The [results](../evals/results.md) list every miss.

The first runs changed the product three times:

| What the test showed | What we changed | Before | After |
|---|---|---|---|
| The learner waits too long | Ask for less thinking on small jobs | 54 s | 12 s |
| Good English gets corrected | A clear rule: a good talk has no fixes | 9 times in 4 talks | 0 |
| Codex blames the learner for misheard words | A place in the form to report them, and code that drops those corrections | 4 of 5 | 0 of 5 |

It also showed what our instructions do **not** add. "Correct my English" finds as many mistakes as we do. The difference is what it leaves alone.

What this test cannot say: if people learn faster. The talks are invented, one run is a small sample, and we wrote both the talks and the instructions. The app keeps its own numbers for each kind of request (time, tokens, tries, result) in **Settings, What your agent did**, so real use can be compared with the test.

## How we know it still works

- About 140 tests with Node's own test runner. No test needs a real agent or the internet: small stand-in programs play Claude, Codex, npm and the tunnels.
- The tests were tested too. We broke 27 lines on purpose, one at a time, most of them behind a promise on this page or in the README. Eleven broke without a failing test, for example the one that switches off the agent's tools. All eleven have a test now.
- Four tests use the finished app like a person: the website in a real browser at phone size, and the ZIP on a computer with and without Node.js.
- A test calculates the contrast of every text colour, in light and dark.
- GitHub runs all of it on Windows, macOS and Linux.

## How AI was used to build it

This project was built with Claude Code. Guilherme Nunes had the problem, chose the method and the direction, and is the first user. Claude wrote most of the code, in small parts, each with its tests. Commits that Claude helped with say so.

Two habits made this work. Every part had to show that it works, with a test or a picture of the real screen, before the next one started. And the quality of the AI answers was measured, not felt.

## Limits, and what comes next

- No answer appears before it is complete.
- Pronunciation is checked word by word, not sound by sound.
- The natural voice speaks only English.
- Free models on the website are weaker and slower than Claude or Codex. We have not measured them.
- One person used it so far. The most important next step is not code: ten learners, four weeks, and a look at which part they skip.
