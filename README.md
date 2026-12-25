# Learn With Your Agent

**Learn anything with the AI agent you already have.** This app runs on your computer, and it makes you speak.

The first pack is **English for software engineers**: 12 topics with lessons, from stand-ups and code review to incidents, system design, interviews, RAG and AI agents. Your agent can write the same kind of lesson for any other topic, language or subject.

![Today: one session in four parts, recall, listen, speak and keep](docs/images/today.jpg)

Most apps count words, points or days in a row. This one counts **minutes of your own voice.**

## One session

| Part | 30 minutes | What you do |
|---|---|---|
| **Recall** | 3 min | You see a situation and say the sentence from memory. |
| **Listen** | 10 min | You watch a short lesson, then shadow it line by line. |
| **Speak** | 14 min | You explain the topic in your own words. Your agent corrects you, and you shadow the better version of *your own message*. |
| **Keep** | 3 min | You save the sentences you want to own. They come back as cards. |

There is also a 10-minute version for busy days.

You stay with one topic for 3 to 7 sessions and use it in a different way each time: explain it, react to it, roleplay, 4-3-2 (the same talk three times, faster each time), write and then say it, talk to a real person, and a final recording to compare with the first one.

The plan moves when you finish a session, not when the calendar says so. Miss a week and you continue where you stopped.

| You shadow the model | You get your own message back, fixed |
|---|---|
| ![Shadowing: the model line, your line, and the words that did not come through](docs/images/shadow.jpg) | ![Feedback: what you said, a better way to say it, and why](docs/images/feedback.jpg) |

## Start

You need [Node.js 24 or newer](https://nodejs.org) and Chrome or Edge. Download this repository, open a terminal in its folder and run:

```powershell
npm install
```

```powershell
npm start
```

The app opens at `http://localhost:4747`, asks a few questions and builds your plan. The starter pack works right away, with recorded audio.

## Your own agent

| Agent | What you need | How it works |
|---|---|---|
| **Claude Code** | Installed. If you are signed out, press **Sign in** in the app | The app starts it in the background |
| **Codex** | Installed. If you are signed out, press **Sign in** in the app | The app starts it in the background |
| **Any chatbot** | Nothing | You copy the request and paste the answer back |

The agent writes your plan, your lessons and your cards, corrects your talks and plays the other person in a roleplay.

**Sign in** opens the agent's own login in a new window, so you do not have to type a command. The app only learns whether you are signed in.

The app runs the official, unmodified program with your own login. It never asks for, reads or stores your password, token or key. The agent starts in an empty folder with its tools switched off, so it can answer but not read or change your files.

Your plan's rules and limits still apply. Read them before you build something bigger on top: [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://developers.openai.com/codex/noninteractive).

### Let the agent use the app

It also works the other way. Connect the app to your agent, and in any project you can say *"add the three sentences I got wrong to my cards"* or *"write a lesson about the bug we just fixed"*. **Settings** shows the exact command for your computer. The agent can read your level, plan, topics and talks, and add cards, lessons, feedback and videos.

## Voice

The starter pack has its own recordings. Everything your agent writes later is read by your browser, until you install the natural voice:

```powershell
npm run voice
```

This downloads about 600 MB once: [Kokoro](https://github.com/hexgrad/kokoro) for speaking (English only for now) and [Whisper](https://github.com/openai/whisper) for writing down what you say. Both then run offline on your computer.

## Lessons are videos

A lesson is a short video that your agent writes as text: scenes, narration and sentences to repeat. The app draws and speaks it, so a new one takes about half a minute and costs no video credits.

You choose the style under the lesson, even while it plays, or in **Settings**:

| Text | Cartoon | 3D |
|---|---|---|
| ![The four steps of RAG as large text, with step 2 marked](docs/images/style-text.jpg) | ![The same steps with a drawn robot that points at step 2 and holds up a picture of a magnifying glass](docs/images/style-cartoon.jpg) | ![The same robot in 3D, with light and shadow](docs/images/style-3d.jpg) |
| Only the words, large and calm. You start with this one | A coach points at each line and holds up a picture of it | The same coach in 3D. Uses more battery |

The coach is your agent. It moves its mouth with the voice, looks at what is new, and listens when it is your turn to speak. Six colleagues take turns to open the lessons. All of them are drawn by the code in this repository, so every lesson has them, also the ones your agent writes.

**Make the video** saves a lesson as an MP4 (1920×1080) in the style you chose, for your phone or your notes. It needs [ffmpeg](https://ffmpeg.org) and Chrome or Edge, and the natural voice for lessons from your agent. A two-minute lesson takes about 45 seconds as text, and a minute and a half with characters.

For **real speakers**, paste a YouTube link, or let your agent find videos for the topic (this needs [yt-dlp](https://github.com/yt-dlp/yt-dlp)). Paste the transcript that YouTube shows, and you can shadow the video line by line. Videos play in YouTube's own player. The app does not download them.

## Cards, and your Anki decks

Cards use [FSRS](https://github.com/open-spaced-repetition/ts-fsrs), the scheduler that Anki also offers. A card shows a situation and a sentence with a gap. You say the whole sentence, then grade how it felt.

Import from Anki on the same computer, or from an `.apkg` or `.colpkg` file, with your schedule and review history. The app reads a copy and never changes your collection. Images and sounds are not imported yet. You can export your cards back to Anki at any time.

## More than one computer

There is no account. Choose a folder that Google Drive, iCloud, Dropbox or Syncthing already keeps in sync, and choose the same folder on the other computer. Each computer writes only its own file there and merges the others. On a new computer, pick **I already use this on another computer** on the first screen.

### On your phone

On the same Wi-Fi, start the app like this, open the address it prints, and type the code once:

```powershell
npm start -- --lan
```

Cards, lessons and videos work this way. **Phones only open the microphone over HTTPS.** The easiest way to get it is [Tailscale](https://tailscale.com/kb/1312/serve), on both the computer and the phone. Use your computer's own Tailscale name:

```powershell
npm start -- --host my-pc.tail1234.ts.net
```

```powershell
tailscale serve --bg 4747
```

Then open `https://my-pc.tail1234.ts.net` on the phone. The first time, Tailscale asks you to turn on HTTPS. Only devices in your Tailscale network can reach that address, and they still need the code. `tailscale serve reset` turns it off.

## Another subject or language

- **One topic:** Topics, *Add a topic*. Give it a title and your notes, and your agent writes the lesson.
- **Your own subject:** answer the first question with anything, for example *Spanish for nurses*.
- **A pack to share:** one JSON file, no code. See [Writing a pack](docs/writing-a-pack.md).

## What leaves your computer

| What | Where it goes | When |
|---|---|---|
| The text of your talks and answers | The company behind your agent | When you ask for a plan, a lesson, feedback, cards or a roleplay |
| Your voice | Google (Chrome) or Microsoft (Edge) | Only while the *browser* writes down what you say. With `npm run voice`, or when you type it, your voice stays here |
| Video searches | YouTube | When you look for or play real speakers |
| Your plan, cards and the text of your talks | The folder you chose | Only if you turn on sync. Recordings are never included |

No account, no tracking, no server of ours. Everything is in one folder, `~/.learnwithyouragent`. Copy it to move, delete it to start again.

## Status

Version 0.1, December 2026. It was built and tested on Windows 11 with Chrome and Codex.

Not tested yet: a real answer from Claude Code and a real login through **Sign in** (both work with a stand-in program), macOS, Linux, and a real phone. If you try one of these, please open an issue, also when it works.

### Roadmap

1. **Use it every day for a month** and fix what gets in the way. Which part do people skip?
2. **`npx learnwithyouragent`**, so nobody has to download the repository.
3. **More agents:** Gemini CLI, opencode, local models with Ollama.
4. **Vertical lesson videos** for phones. The scenes already fit 9:16, only the export is missing.
5. **More packs:** other jobs, other languages, and natural voices for them.
6. **Pronunciation:** which *sound* was hard to understand, not only which word.
7. **Images and sounds** from Anki.
8. **Hosted accounts**, only if a shared folder turns out not to be enough.

## Similar projects

There are many good ones, and some may fit you better. [This page](docs/similar-projects.md) compares them.

## Contributing

Lessons, packs and small fixes are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
