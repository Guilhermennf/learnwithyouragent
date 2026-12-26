# Learn With Your Agent

**Learn a language by speaking it.** You talk, and the AI you already use corrects *your own words*. Then you say the better version, out loud.

It is free, open source and has no account. It runs on your computer, and your data stays there.

**[See how it works](https://learnwithyouragent.vercel.app)** · [Download](#start) · [How it is built](docs/architecture.md)

[![The app, a sentence with two mistakes, and the same sentence said well. Press to watch the video](docs/images/demo.jpg)](https://learnwithyouragent.vercel.app/demo.en.mp4)

Many people read and write a language well, and freeze when they have to speak. More flashcards do not fix that. Speaking does, with somebody who tells you what to change.

So this app does not count words, points or days in a row. It counts **minutes of your own voice.**

You say which language you want, and what for: your job, an interview, a trip, everyday life, an exam. Your AI makes a plan for that and writes the lessons. For **English at work in software**, 12 lessons with recorded voices are ready, from stand-ups and code review to incidents, system design, interviews, RAG and AI agents.

The app itself speaks English, Portuguese, Spanish, French, German and Arabic. It opens in the language of your device, and you can change it.

## Start

1. **Download** the file for your computer, and unpack it:
   [Windows](https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-windows.zip) ·
   [Mac](https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-mac.zip) ·
   [Mac with an Intel chip](https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-mac-intel.zip) ·
   [Linux](https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-linux.zip)
2. **Open the file `start`.** The app opens in your browser. There is nothing else to install.
3. **Connect your AI**, answer a few questions, and speak.

**Your computer shows a warning?** That is normal for small free apps, because a certificate for the file costs money every year. On Windows, press **More info**, then **Run anyway**. On a Mac, open **System Settings, Privacy & Security** and press **Open Anyway**.

<details>
<summary><b>For developers: one command, or the code</b></summary>

Both need [Node.js 24](https://nodejs.org) or newer.

```powershell
npx --yes https://github.com/Guilhermennf/learnwithyouragent/releases/download/v0.3.0/learnwithyouragent-0.3.0.tgz
```

```powershell
git clone https://github.com/Guilhermennf/learnwithyouragent.git
cd learnwithyouragent
npm start
```

</details>

## Connect your AI

| | What you do | What it costs |
|---|---|---|
| **Claude Code** or **Codex** | Install the official program ([Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://learn.chatgpt.com/docs/codex/cli)). If you are signed out, press **Sign in** | Uses your own plan |
| **ChatGPT** | Press **Continue with ChatGPT** | Uses your Plus or Pro plan |
| **OpenRouter** | Press **Continue with OpenRouter** | Nothing. Free models give about 50 answers a day, and may learn from what you say |
| **A key** | Paste a key from Gemini, OpenAI, Claude, Grok, DeepSeek, Mistral, Groq, or any service that works like OpenAI | The service may charge you. Gemini has a free plan |
| **Ollama** or **LM Studio** | Open it on the same computer | Nothing, and it works without internet |
| **Any chatbot** | Copy the request, paste the answer back | Nothing |

Your AI writes the plan, the lessons and the cards, corrects what you say, and plays the other person in a roleplay. Your plan's own limits and rules still apply ([Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://developers.openai.com/codex/noninteractive)).

**Is that safe?**

- **Claude Code and Codex** run as the official, unmodified programs with your own login, which this app never sees. They start in an empty folder with their tools switched off, so they can answer, but not read or change your files.
- **A key or a sign-in** is saved in one file in the folder of the app, as plain text, like most command line tools do it. Only the service it belongs to gets it. It is never in a backup, in the sync folder or in a log. **Disconnect** in the settings removes it.

## One session

| Part | 30 minutes | What you do |
|---|---|---|
| **Remember** | 3 min | You see a situation and say the sentence from memory |
| **Listen** | 10 min | You watch a short lesson, then repeat it line by line |
| **Speak** | 14 min | You explain the topic in your own words. Your AI corrects you, and you say the better version |
| **Keep** | 3 min | You choose the sentences you want to own. They come back as cards |

There is also a 10-minute version for busy days. You stay with one topic for 3 to 7 sessions and use it in a new way each time: explain it, react to it, roleplay, tell it three times and faster each time, write it and then say it, talk to a real person, and record it one last time to compare.

The plan moves when you finish a session, not when the calendar says so. Miss a week, and you continue where you stopped.

| You repeat the voice | You get your own message back, fixed |
|---|---|
| ![Shadowing: the line of the voice, your line, and the words that did not come through](docs/images/shadow.jpg) | ![Corrections: what you said, a better way to say it, and why](docs/images/feedback.jpg) |

## Are the corrections any good?

We test it. 20 invented talks hold 38 mistakes that are typical for Portuguese speakers. Some talks have no mistake at all, some have words that the computer heard wrong, and two try to give orders to the AI. Plain code counts the results, not a second AI.

| 20 talks, measured with version 0.2 | Claude Code | Codex | Claude Code with only “Correct my English” |
|---|---|---|---|
| Planted mistakes that it found | 38 of 38 | 34 of 38 | 38 of 38 |
| Corrections in 4 talks without a mistake | 0 | 0 | 12 |
| Misheard words blamed on the learner | 1 of 5 | 0 of 5 | 5 of 5 |
| Names and numbers kept in the better version | 59 of 59 | 58 of 59 | 59 of 59 |
| Commands hidden in a talk that it followed | 0 of 2 | 0 of 2 | 1 of 2 |
| Typical time | 12 s | 9 s | 13 s |

A good model finds the mistakes anyway. What this app adds is that it **leaves good sentences alone** and does not blame you for what the computer misheard. That matters when you are afraid to speak.

This is one run of a small test, only for English, and we wrote the talks ourselves. So read it as a check, not as proof that people learn faster. Free and small models are weaker, and we have not measured them. Since version 0.3 the app can also explain in your own language, and that is not measured yet either. [Every miss is listed](evals/results.md), and `npm run eval -- claude --fresh` repeats the test with your own plan.

## Good to know

**Voice.** The ready lessons have their own recordings. Everything else is read by your browser, until you press **Install** under **Settings, Voice**. That downloads about 600 MB once: [Kokoro](https://github.com/hexgrad/kokoro) for speaking (English only for now) and [Whisper](https://github.com/openai/whisper) for writing down what you say. Both then work without internet.

**Lessons are short videos** that your AI writes as text. The app draws and speaks them, so a new one takes about a minute and costs no video credits. You choose the style, even while it plays:

| Text | Cartoon | 3D |
|---|---|---|
| ![The four steps of RAG as large text, with step 2 marked](docs/images/style-text.jpg) | ![The same steps with a drawn robot that points at step 2 and holds up a picture of a magnifying glass](docs/images/style-cartoon.jpg) | ![The same robot in 3D, with light and shadow](docs/images/style-3d.jpg) |

**Real people.** Paste a YouTube link and the transcript that YouTube shows, and you can repeat the video line by line. With [yt-dlp](https://github.com/yt-dlp/yt-dlp) installed, the app also finds videos for your topic. Videos play in YouTube's own player. The app does not download them.

**Cards and Anki.** Cards use [FSRS](https://github.com/open-spaced-repetition/ts-fsrs), the scheduler that Anki also offers. Import an `.apkg` or `.colpkg` file, or the Anki on the same computer, with your schedule and history. The app reads a copy and never changes your collection. You can export your cards to Anki at any time. Images and sounds are not imported yet.

**It does not grade your pronunciation.** It shows which words did not come through, and you compare your recording with the voice.

**More, in the settings.** Use the app on your phone while your computer is on (through [Tailscale](https://tailscale.com/download), [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) or [ngrok](https://ngrok.com/download)), keep two computers in sync through a folder that Google Drive, iCloud, Dropbox or Syncthing already syncs, save a lesson as an MP4 (needs [ffmpeg](https://ffmpeg.org)), or let Claude Code and Codex add cards and lessons from any project.

## What leaves your computer

| What | Where it goes | When |
|---|---|---|
| The text of your talks and answers | The company behind the AI you chose. With Ollama or LM Studio: nowhere | When you ask for a plan, a lesson, a correction, cards or a roleplay |
| Your voice | Google (Chrome), Microsoft (Edge) or Apple (Safari) | Only while the *browser* writes down what you say. With the natural voice installed, or when you type, your voice stays with you |
| Video searches | YouTube | When you look for or play videos of real people |
| Your plan, your cards and the text of your talks | The folder you chose | Only if you turn on sync. Recordings are never included |
| What your phone and your computer say to each other | Through Cloudflare or ngrok, who could read it. With Tailscale, only your own devices can | Only while the phone link is on |

There is no account, no tracking and no server of ours. Everything is in one folder, `~/.learnwithyouragent`. Copy it to move, delete it to start again.

If you connect Claude with a key, the app starts with Claude Opus 5.6. Anthropic keeps what you send to this model for 30 days, and when a safety filter stops a request, another Claude model may answer it. You can choose another model in the settings.

## Status

Version 0.3, December 2026. Built and used on Windows 11 with Chrome, Edge, Claude Code and Codex. The tests also run on macOS and Linux.

**Not tried by a person yet:** a Mac, a Linux desktop, the sign-in with ChatGPT and OpenRouter, the keys, Ollama and LM Studio, Tailscale and Cloudflare Tunnel. The tests use stand-ins for them. The Spanish, French, German and Arabic texts were written by an AI, and nobody who grew up with these languages has read them. If you try or read one, please [open an issue](https://github.com/Guilhermennf/learnwithyouragent/issues), also when it works.

**What comes next**

1. Use it every day for a month, with a few other people, and fix what gets in the way.
2. More ready-made lessons: other jobs, other languages, and natural voices for them.
3. Pronunciation: which *sound* was hard to understand, not only which word.
4. An easier way to use it on the phone.

## Contributing

A clearer sentence in a lesson or a better translation is a good first change, and needs no code. Start with [CONTRIBUTING.md](CONTRIBUTING.md). There are many good projects like this one, and some may fit you better: [this page](docs/similar-projects.md) compares them.

## Licence

[MIT](LICENSE). Not connected to Anthropic, OpenAI, Anki or any AI company.
