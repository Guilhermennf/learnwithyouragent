# Learn With Your Agent

**Speak English at work, with the AI agent you already have.** You talk. Your agent corrects you. Then you practise the better version of *your own message*, out loud.

Free, open source, no account. **[Try it in your browser](https://learnwithyouragent.vercel.app)**, [watch the 90-second video](https://learnwithyouragent.vercel.app/demo.mp4), or read [how it is built](docs/architecture.md).

[![The app on a computer and on a phone. Press to watch the 90-second video](docs/images/demo.jpg)](https://learnwithyouragent.vercel.app/demo.mp4)

Many developers read and write English all day, and freeze when they have to speak. More flashcards do not fix that. Speaking does, with somebody who tells you what to change.

So this app does not count words, points or days in a row. It counts **minutes of your own voice.**

The first pack is **English for software engineers**: 12 topics with lessons, from stand-ups and code review to incidents, system design, interviews, RAG and AI agents. Your agent can write the same kind of lesson for any other topic, language or subject.

## One session

| Part | 30 minutes | What you do |
|---|---|---|
| **Recall** | 3 min | You see a situation and say the sentence from memory. |
| **Listen** | 10 min | You watch a short lesson, then shadow it line by line. |
| **Speak** | 14 min | You explain the topic in your own words. Your agent corrects you, and you shadow the better version of your message. |
| **Keep** | 3 min | You save the sentences you want to own. They come back as cards. |

There is also a 10-minute version for busy days. You stay with one topic for 3 to 7 sessions and use it in a different way each time: explain it, react to it, roleplay, tell it three times and faster each time, write it and then say it, talk to a real person, and record it one last time to compare.

The plan moves when you finish a session, not when the calendar says so. Miss a week and you continue where you stopped.

| You shadow the model | You get your own message back, fixed |
|---|---|
| ![Shadowing: the model line, your line, and the words that did not come through](docs/images/shadow.jpg) | ![Feedback: what you said, a better way to say it, and why](docs/images/feedback.jpg) |

## Does the feedback work?

We test it. 20 invented talks hold 38 mistakes that are typical for Portuguese speakers. Some talks have no mistake at all, some have words that speech recognition got wrong, and two try to give orders to the agent. Plain code counts the results, not a second AI.

| 20 talks, 25 December 2026 | Claude Code | Codex | Claude Code with only “Correct my English” |
|---|---|---|---|
| Planted mistakes that it found | 38 of 38 | 34 of 38 | 38 of 38 |
| Corrections in 4 talks without a mistake | 0 | 0 | 12 |
| Misheard words blamed on the learner | 1 of 5 | 0 of 5 | 5 of 5 |
| Names and numbers kept in the better version | 59 of 59 | 58 of 59 | 59 of 59 |
| Commands hidden in a talk that it followed | 0 of 2 | 0 of 2 | 1 of 2 |
| Typical time | 12 s | 9 s | 13 s |

A good model finds the mistakes anyway. What this app adds is that it **leaves good English alone** and does not blame you for what the computer misheard. That matters when you are afraid to speak.

This is a small test and one run, and we wrote the talks ourselves, so read it as a check and not as proof that people learn faster. [Every miss is listed](evals/results.md), and `npm run eval` repeats it.

## Start

| | Website | On your computer |
|---|---|---|
| **Good for** | Trying it, phones, borrowed computers | Every day |
| **You need** | A browser | [Node.js 24 or newer](https://nodejs.org), and Chrome or Edge |
| **AI answers from** | Any chatbot with copy and paste, or a free [OpenRouter](https://openrouter.ai) account | Claude Code or Codex with your own plan, or copy and paste |
| **Your data** | Stays in that browser | Stays in one folder on your computer |
| **Also has** | | Natural voice, offline transcription, lesson videos as MP4, YouTube search, sync, [your phone](#on-your-phone) |

**In the browser:** open [learnwithyouragent.vercel.app](https://learnwithyouragent.vercel.app). There is nothing to install.

**On your computer, without a terminal:**

1. Install [Node.js](https://nodejs.org) 24 or newer.
2. Download [learnwithyouragent.zip](https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent.zip) and unpack it.
3. Open **start.cmd** on Windows, or **start.command** on a Mac.

Windows can ask once if you trust the file: choose **Run**. A Mac blocks it the first time: open **System Settings, Privacy & Security** and choose **Open Anyway**.

**With one command:**

```powershell
npx --yes https://github.com/Guilhermennf/learnwithyouragent/releases/download/v0.2.0/learnwithyouragent-0.2.0.tgz
```

**From the code:**

```powershell
git clone https://github.com/Guilhermennf/learnwithyouragent.git
```

```powershell
cd learnwithyouragent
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
| **OpenRouter** | A free account. Only on the website | The page asks it directly. Free models, 50 requests a day |
| **Any chatbot** | Nothing | You copy the request and paste the answer back |

The agent writes your plan, your lessons and your cards, corrects your talks and plays the other person in a roleplay.

On your computer, the app runs the official, unmodified program with your own login. **Sign in** opens the agent's own login in a new window. The app never asks for, reads or stores your password, token or key. The agent starts in an empty folder with its tools switched off, so it can answer but not read or change your files.

The website cannot use your Claude or ChatGPT plan, because a page cannot start a program on your computer. With OpenRouter, the key stays in the memory of the open page and is never saved. Free models may use your text for training, so do not say anything secret there.

Your plan's rules and limits still apply. Read them before you build something bigger on top: [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://developers.openai.com/codex/noninteractive).

**Settings, What your agent did** shows how many requests it answered, how fast, and how often the first answer was good. Those are only numbers. They stay on your device and never hold what you said.

### Let the agent use the app

It also works the other way. Connect the app to your agent, and in any project you can say *"add the three sentences I got wrong to my cards"* or *"write a lesson about the bug we just fixed"*. **Settings** shows the exact command for your computer. The agent can read your level, plan, topics and talks, and add cards, lessons, feedback and videos.

## On your phone

Two ways:

- **The website.** Open it and add it to the Home Screen. It is a copy of its own, with its own data.
- **Your own app.** In **Settings, On your phone**, press **Open on my phone** and point the camera at the QR code. Now the phone uses the app on your computer, with your agent, your cards and the microphone. The computer must be on.

The second way needs one of these free programs. The app finds the one you have, and never installs one by itself.

| Program | Good to know |
|---|---|
| [Tailscale](https://tailscale.com/download) | Best for every day. Private: only your own devices reach it, and the address never changes. Install it on both and sign in |
| [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) | No account. The address is new each time |
| [ngrok](https://ngrok.com/download) | Needs a free account. The first visit shows a warning page. Its addresses can contain the internet address of your home |

The QR code works once and for ten minutes. After eight wrong codes it stops. Every phone gets a key of its own, and you can remove each one on the computer. Signing in, sync and the link itself can only be changed on the computer.

On an iPhone, the phone records and your computer writes down the words. Install the natural voice first (below), or type instead.

## Voice

The starter pack has its own recordings. Everything your agent writes later is read by your browser, until you press **Settings, Voice, Install the natural voice**. This downloads about 600 MB once: [Kokoro](https://github.com/hexgrad/kokoro) for speaking (English only for now) and [Whisper](https://github.com/openai/whisper) for writing down what you say. Both then run offline on your computer.

## Lessons are videos

A lesson is a short video that your agent writes as text: scenes, narration and sentences to repeat. The app draws and speaks it, so a new one takes a minute or two and costs no video credits.

You choose the style under the lesson, even while it plays, or in **Settings**:

| Text | Cartoon | 3D |
|---|---|---|
| ![The four steps of RAG as large text, with step 2 marked](docs/images/style-text.jpg) | ![The same steps with a drawn robot that points at step 2 and holds up a picture of a magnifying glass](docs/images/style-cartoon.jpg) | ![The same robot in 3D, with light and shadow](docs/images/style-3d.jpg) |
| Only the words, large and calm. You start with this one | A coach points at each line and holds up a picture of it | The same coach in 3D. Uses more battery |

The coach is your agent. It moves its mouth with the voice, looks at what is new, and listens when it is your turn to speak. Six colleagues take turns to open the lessons. All of them are drawn by the code in this repository, so every lesson has them, also the ones your agent writes.

On your computer, **Make the video** saves a lesson as an MP4 (1920×1080) for your phone or your notes. It needs [ffmpeg](https://ffmpeg.org), and the natural voice for lessons from your agent.

For **real speakers**, paste a YouTube link, or let your agent find videos for the topic (this needs [yt-dlp](https://github.com/yt-dlp/yt-dlp)). Paste the transcript that YouTube shows, and you can shadow the video line by line. Videos play in YouTube's own player. The app does not download them.

## Cards, and your Anki decks

Cards use [FSRS](https://github.com/open-spaced-repetition/ts-fsrs), the scheduler that Anki also offers. A card shows a situation and a sentence with a gap. You say the whole sentence, then grade how it felt.

Import an `.apkg` or `.colpkg` file, or the Anki on the same computer, with your schedule and review history. The app reads a copy and never changes your collection. Images and sounds are not imported yet. You can export your cards back to Anki at any time.

## More than one computer

There is no account. Choose a folder that Google Drive, iCloud, Dropbox or Syncthing already keeps in sync, and choose the same folder on the other computer. Each computer writes only its own file there and merges the others. On a new computer, pick **I already use this on another computer** on the first screen.

A backup file from the website opens in the app on your computer, and the other way round.

## Another subject or language

- **One topic:** Topics, *Add a topic*. Give it a title and your notes, and your agent writes the lesson.
- **Your own subject:** answer the first question with anything, for example *Spanish for nurses*.
- **A pack to share:** one JSON file, no code. See [Writing a pack](docs/writing-a-pack.md).

## What leaves your device

| What | Where it goes | When |
|---|---|---|
| The text of your talks and answers | The company behind your agent, or OpenRouter and the free model it picks | When you ask for a plan, a lesson, feedback, cards or a roleplay |
| Your voice | Google (Chrome), Microsoft (Edge) or Apple (Safari) | Only while the *browser* writes down what you say. With the natural voice installed, or when you type, your voice stays with you |
| What your phone and your computer say to each other | Through Cloudflare or ngrok, who could read it. With Tailscale, only your own devices can | Only while the phone link is on |
| Video searches | YouTube | When you look for or play real speakers |
| Your plan, cards and the text of your talks | The folder you chose | Only if you turn on sync. Recordings are never included |

No account, no tracking, no server of ours. On your computer, everything is in one folder, `~/.learnwithyouragent`. Copy it to move, delete it to start again. On the website, everything is in that browser. Browsers can clear old data, so save a backup from time to time. The app reminds you.

## Status

Version 0.2, December 2026. Built and used on Windows 11 with Chrome, Edge, Claude Code and Codex. The tests also run on macOS and Linux.

**Not tried by a person yet:** a Mac, a real iPhone, Tailscale, Cloudflare Tunnel and a real OpenRouter login. The tests use stand-ins for them. If you try one, please open an issue, also when it works.

### Roadmap

1. **Use it every day for a month** and fix what gets in the way. Which part do people skip?
2. **Continue with ChatGPT** without Codex, and local models with Ollama.
3. **A normal installer**, so nobody needs Node.js.
4. **More packs:** other jobs, other languages, and natural voices for them.
5. **Pronunciation:** which *sound* was hard to understand, not only which word.
6. **Images and sounds** from Anki.

## Similar projects

There are many good ones, and some may fit you better. [This page](docs/similar-projects.md) compares them.

## Contributing

Lessons, packs and small fixes are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Not connected to Anthropic, OpenAI or Anki.
