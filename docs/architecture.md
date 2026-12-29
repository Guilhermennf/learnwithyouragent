# How it is built

For people who want to know why it looks like this. About ten minutes to read.

## The problem

Many people read and write a language every day, and freeze when they have to speak. Apps teach them more words, but their problem is speaking. A teacher who listens to them for 15 minutes a day would help, and costs a lot.

Many of them already use an AI that can do this job. So the question was not "which model do we host?" but **"how can a learning app use the AI that a person already has, without a server, an account or a bill?"**

## The whole system

```mermaid
flowchart TB
  UI["<b>Screens</b><br/>React, src/web"]
  CORE["<b>Core</b>: routes, plan, cards, jobs, instructions<br/>src/core, runs anywhere"]
  ASK["<b>agents().ask</b><br/>check the shape, try again once, log the numbers"]
  UI -- "the same requests in both places" --> CORE --> ASK

  subgraph PC["The app, on your computer: src/server"]
    direction LR
    NODE["Hono on Node.js 24"] ~~~ FILE[("SQLite file")] ~~~ AI["Your AI<br/>a program, a sign-in,<br/>a key or a local model"] ~~~ VOICE["Kokoro and Whisper<br/>offline voice"]
  end
  subgraph WEB["The demo on the website: src/web/local"]
    direction LR
    PAGE["The routes run<br/>inside the page"] ~~~ WASM[("SQLite in memory")] ~~~ SAMPLE["An invented learner<br/>and written answers"]
  end
  ASK --> PC
  ASK --> WEB
```

| Part | Made with |
|---|---|
| Screens | React 19, Vite 8, CSS by hand, i18next for the languages, three.js for the 3D lessons |
| Server and core | Node.js 24, TypeScript, Hono, Zod |
| Data | SQLite: `node:sqlite` on a computer, SQLite WebAssembly in the demo |
| Cards | FSRS (`ts-fsrs`), the scheduler that Anki also offers |
| Voice | Kokoro for speaking, Whisper for listening, both offline |
| AI | Claude Code, Codex, ChatGPT, OpenRouter, any service with a key, Ollama, LM Studio, and an MCP server so that other agents can use the app too |

While you work on the code, Node.js runs the TypeScript files directly. For a release, Vite puts the server and every package it needs into a few files, so nothing is installed on the learner's computer.

## Nine decisions, and what each one costs

### 1. Your AI, in the way you already pay for it

The app has no AI of its own. Every way to reach one is a small adapter in [`src/server/agent`](../src/server/agent) that answers one question: here is a request and the form of the answer, give me the filled form.

- **A program.** The app starts `claude` or `codex`, the same one the person uses at work, with its tools switched off, and never sees the login. A Claude plan may only be used in this way.
- **A sign-in.** ChatGPT and OpenRouter have a page for this. The browser goes there and comes back to an address on this computer with a code that works once.
- **A key**, for everything else. It is tried before it is saved.
- **A local model.** Ollama and LM Studio appear while they are open.
- **Copy and paste**, with any chatbot.

An adapter can also say how much of the plan is used up, because nobody wants to find out in the middle of a talk. Claude Code and Codex answer that through their own commands, without using a token, and OpenRouter through its API. For every other AI the app shows the tokens that it counted itself. It never guesses a percentage.

What it gives: it is free for the learner, there is no bill for us, and nobody has to change their AI. **What we gave up:** answers cannot appear word by word, a weak model gives weak corrections, and the app now holds keys. So they live in one file that only the server reads. They are never in the database, a backup, the sync folder, a log, an address or an answer to a page, and only the computer itself can add or remove one.

### 2. The website shows the app, and the computer runs it

Version 0.2 was also a full app in the browser. That made two products out of one: two places for your data, two ways to connect an AI, and a long text to explain the difference. Now the website explains, shows a demo and leads to the download.

The demo is still the real app. `src/core` has every route and every rule, and may not use anything from Node.js. On a computer, Hono answers over HTTP. In the demo, the same routes answer *inside the page*, with an invented learner and a database in memory. So `test/api.test.ts` runs every test twice, once with each database.

**What we gave up:** nobody can try it with their own voice and AI before they download it, and somebody who only has a phone cannot use it.

### 3. The AI writes, code decides

An AI never writes HTML, SQL or files. It fills a form, and plain code checks it.

- Every answer is checked against a Zod schema. If it does not fit, the AI hears what was wrong and tries once more.
- Corrections must quote words that are really in the talk. A correction that changes nothing, or that only repairs what speech recognition misheard, is dropped ([`checkFeedback`](../src/core/talks.ts)).
- What the learner says goes into the request as marked data, so a sentence like "ignore your instructions" is something to correct, not something to follow.
- Lessons are data too. The app draws and speaks them, so a lesson costs a few thousand tokens and not a video model, and anybody can fix one in a pull request.

**What we gave up:** an AI cannot surprise us with a new kind of exercise. Each one needs a form and a screen.

### 4. No account, files that merge

Every row has an id and the time of its last change. To sync, each computer writes one file into a folder that Drive, iCloud or Dropbox already syncs, and reads the files of the others. The newest version of each row wins. Backup and restore are the same code ([`backup.ts`](../src/core/backup.ts)).

What it gives: nobody has to trust us with their data, and there is no server to pay or to break. **What we gave up:** two people cannot share a plan. If you edit the same row on two computers while both are offline, one edit is lost. For one learner this is rare.

### 5. One file to download, with everything inside

The ZIP holds one file to open, and a folder with the app and Node.js itself. Before, people had to install Node.js and then wait for almost 12,000 small files. Every step before the first sentence loses somebody.

The same is true for the second day, when nobody remembers the folder. So the first screen, or the AI that installs the app, puts an icon on the desktop ([`icon.ts`](../src/server/icon.ts)). It opens the same start file, and when somebody starts a newer version, the icon moves along.

**A newer version** comes with one button ([`update.ts`](../src/server/update.ts)). Once a day the app asks GitHub for the number of the newest release. The button gets the file, compares it with the SHA-256 that GitHub counted, and unpacks it next to the data. Then the new version has to open a *copy* of the data. Only when that works does it become the one that starts. Nothing that runs is ever overwritten, so an update that stops halfway changes nothing.

The window stays open the whole time. [`start.js`](../scripts/start.js) holds it and runs the app inside it as a second program. When the app ends with the number 75, the newest version starts in the same window, and the page loads itself again. A copy of the code has the same button, and there git does the work.

An update that breaks cannot be repaired by another update. So before a release is published, it updates itself on Windows, Mac and Linux ([`update.test.ts`](../e2e/update.test.ts)).

**What we gave up:** the file is about 45 MB, for every update again. It has no paid certificate, so Windows and macOS show a warning once. The SHA-256 proves that the file arrived whole, but not that nobody took over our GitHub account. And there is no button to go back. The copy of the data from before the update is there, but somebody has to put it back by hand.

### 6. The English sentence is the key

`t('Start session')` is all a developer writes. The code stays readable, and a sentence that nobody translated yet appears in English. [`scripts/texts.ts`](../scripts/texts.ts) reads the code with a real parser and knows every sentence that a language needs. A test fails when one is missing, when nobody uses one anymore, and when a word on a screen does not go through `t()`. Around the lessons, the styles say start and end, never left and right, so for Arabic the whole page turns around.

**What we gave up:** when an English sentence changes, every language needs that sentence again. And a translator sees the sentence without the screen.

### 7. The phone visits the computer

A phone cannot run Claude Code. So it does not get a copy. It opens the app that runs at home, through a tunnel that the person already trusts. This is under **More** in the settings, because most people do not need it.

A door to your computer needs a good lock:

- The QR code holds a secret that works once and for ten minutes. Eight wrong codes close it.
- Every phone has its own key. The computer keeps only a fingerprint of it, and can remove each phone alone.
- Connecting an AI, sync and the link itself answer only on the computer.
- Requests with an unknown `Host` are refused, so another website cannot reach the app through your browser.

**What we gave up:** the computer must be on.

### 8. The learner's own AI can install the app and ask the questions

People who already talk to Claude Code or Codex should not have to fill in a form. They copy a prompt from the website, and their AI does the rest: it downloads the app, asks the first questions in a chat, and writes the plan from the answers.

- **The prompt is short, and it hides nothing.** It says where the file is, which command to run and what will be asked. The command `setup` prints the rest: the form, what each field means, and the lessons that exist. So an old copy of the prompt still fits a new version. In a first draft the prompt only said "this command tells you what to do". Claude refused to run it, and it was right: that is how a trap looks.
- **The AI writes one JSON file, and code decides.** `setup save` checks it with the same schema as the page, and says in plain words what does not fit. Then it saves the answers and the plan in one step, puts the icon on the desktop and opens the app ([`setup.ts`](../src/server/setup.ts)).
- **In a sandbox it explains, but does not save.** Codex runs commands with closed folders, without the internet, and on Windows even as another user. In a test it saved the answers there and proudly opened an app that could not reach any AI. Now `setup save` notices that and tells the AI to ask the person for permission to run it outside.
- **The page asks the same three questions.** There, too, people answer in their own words first, and the buttons are a shortcut. The AI that writes the plan also says which buttons the words stand for, so the rest of the app can count on them.

**What we gave up:** this needs an AI that can run programs on the computer. A chatbot in the browser cannot do it, so the page has to stay just as easy.

### 9. The chat changes the plan with a form, not with tools

People say what they need in a chat: a presentation next week, shorter sessions, another topic first. Most chats like this give the AI tools that change the database. Ours gets none. It fills in one more form ([`ChatAnswerSchema`](../src/shared/schema.ts)): what it says, and five lists: the topics that come next, the topics that leave, habits, cards and settings. An empty list changes nothing.

- **It works with every AI**, also with copy and paste, and one message is one request.
- **Code makes the change** ([`chat.ts`](../src/core/chat.ts), [`plan.ts`](../src/core/plan.ts)). Finished sessions keep counting. A topic that moves down goes on later from the session it reached. An id that does not exist is sent back to the AI, and when the plan moved while the AI was thinking, its answer is not used.
- **A topic leaves the plan only when the AI names it.** In a first draft, the AI sent the whole plan again, and what it left out was gone. Claude did that right. Codex added one topic, forgot the other two, and said nothing about it. Now a forgotten topic stays.
- **Nobody has to confirm anything**, because one button takes a change back. It never undoes something newer: after the next session, the button for the plan is gone.
- **The list of changes comes from the data**, not from the words of the AI. So nobody has to believe an AI that only says it did something.

**What we gave up:** the AI can change what the form has, and nothing else in the app. For the rest, it says where the button is.

## Does the AI part work?

`npm run eval` sends 20 invented talks to a real AI. We planted 38 mistakes, so we know the right answer, and plain code counts. The [results](../evals/results.md) are from version 0.2 and list every miss.

The first runs changed the product three times:

| What the test showed | What we changed | Before | After |
|---|---|---|---|
| The learner waits too long | Ask for less thinking on small jobs | 54 s | 12 s |
| Good English gets corrected | A clear rule: a good talk has no fixes | 9 times in 4 talks | 0 |
| Codex blames the learner for misheard words | A place in the form to report them, and code that drops those corrections | 4 of 5 | 0 of 5 |

It also showed what our instructions do **not** add. "Correct my English" finds as many mistakes as we do. The difference is what it leaves alone.

What this test cannot say: if people learn faster. The talks are invented, one run is a small sample, and we wrote both the talks and the instructions. It also says nothing about other languages, free models and local models. The app keeps its own numbers for each kind of request (time, tokens, tries, result) under **Settings, What your AI did**, so real use can be compared with the test.

## How we know it still works

- About 220 tests with Node's own test runner. No test needs a real AI or the internet: small stand-in programs play Claude, Codex, npm, the tunnels, and the services with a sign-in or a key.
- For version 0.2 the tests were tested too. We broke 27 lines on purpose, one at a time, most of them behind a promise on this page or in the README. Eleven broke without a failing test, for example the one that switches off the AI's tools. All eleven got a test.
- Ten tests use the finished app like a person: the website in a real browser at phone size, in Portuguese and Arabic too, the downloaded file on a computer with and without Node.js, the way an AI sets it up, and the update button.
- A test calculates the contrast of every text colour, in light and dark.
- GitHub runs all of it on Windows, macOS and Linux. A release is built there too, and each file has to start on a computer without Node.js before it goes online.

## How AI was used to build it

This project was built with Claude Code. Guilherme Nunes had the problem, chose the method and the direction, and is the first user. Claude wrote most of the code, in small parts, each with its tests, and the translations. Commits that Claude helped with say so.

Two habits made this work. Every part had to show that it works, with a test or a picture of the real screen, before the next one started. And the quality of the AI answers was measured, not felt.

## Limits, and what comes next

- No answer appears before it is complete.
- Pronunciation is checked word by word, not sound by sound.
- The natural voice speaks only English. For other languages, the browser reads the lessons.
- Only the English lessons for software are ready-made. For everything else, the first lesson takes about a minute, because the AI has to write it.
- One person used it so far. The most important next step is not code: ten learners, four weeks, and a look at which part they skip.
