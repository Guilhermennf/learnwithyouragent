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
3. **Answer three questions** in your own words, and **connect your AI**. It writes your plan, and you begin to speak.

**Next time,** double-click the icon **Learn With Your Agent** on your desktop. You never need a terminal. Is there no icon? Open `start` again, and create one under **Settings, Open the app**.

**A new version?** The app says so on its first page. Press **Update**, and a minute later the new version is open, with all your data. This works since version 0.5. If yours is older, download the file once more. Your data stays there too.

**Your computer shows a warning?** That is normal for small free apps, because a certificate for the file costs money every year. On Windows, press **More info**, then **Run anyway**. On a Mac, open **System Settings, Privacy & Security** and press **Open Anyway**.

### Or let your AI do it

Copy this prompt and send it to an AI that can work on your computer, for example Claude Code, Codex or Cursor, also inside the Claude and ChatGPT apps. It installs the app, asks you the questions in a chat and writes your plan. It may ask for your permission a few times, which is normal. A chatbot in the browser cannot do this.

```text
Install Learn With Your Agent on this computer and set it up for me. It is a free, open source app for learning a language by speaking it: https://github.com/Guilhermennf/learnwithyouragent

1. Download the newest version and unpack it into a new folder in my home folder. This is the file for Windows: https://github.com/Guilhermennf/learnwithyouragent/releases/latest/download/learnwithyouragent-windows.zip. On a Mac the name ends in -mac.zip, on an older Mac with an Intel chip in -mac-intel.zip, and on Linux in -linux.zip.
2. In that folder, run ".\start.cmd setup". On a Mac and on Linux it is "./start.command setup". It prints the form with the settings of the app.
3. Ask me what you need for the form, one question at a time and in my language: which language I speak, which one I want to learn, what for, and where I get stuck. I answer in my own words.
4. Save the form the way it describes. That also puts an icon on my desktop and opens the app. Then tell me in a few words how to begin.

Before you do something on my computer, say in simple words what it is. Never ask me for a password or a key. If you cannot run programs on my computer, tell me, and send me to https://learnwithyouragent.vercel.app.
```

You have the app already? Its first page has a shorter prompt, under **I would rather answer in a chat with my AI**.

<details>
<summary><b>For developers: one command, or the code</b></summary>

Both need [Node.js 24](https://nodejs.org) or newer.

```powershell
npx --yes https://github.com/Guilhermennf/learnwithyouragent/releases/download/v0.6.0/learnwithyouragent-0.6.0.tgz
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
| **Claude Code** | Press **Install Claude Code**. A window with the [official installer](https://code.claude.com/docs/en/setup) opens, then the sign-in. You type nothing | Uses your paid Claude plan. The free plan does not include Claude Code |
| **Codex** | Install the [official program](https://learn.chatgpt.com/docs/codex/cli). If you are signed out, press **Sign in** | Uses your ChatGPT plan |
| **ChatGPT** | Press **Continue with ChatGPT** | Uses your Plus or Pro plan |
| **OpenRouter** | Press **Continue with OpenRouter** | Nothing. Free models give about 50 answers a day, and may learn from what you say |
| **A key** | Paste a key from Gemini, OpenAI, Claude, Grok, DeepSeek, Mistral, Groq, or any service that works like OpenAI | The service may charge you. Gemini has a free plan |
| **Ollama** or **LM Studio** | Install [Ollama](https://ollama.com/download) or [LM Studio](https://lmstudio.ai), open it and choose a model. The app finds it by itself | Nothing, and it works without internet. It needs a strong computer |
| **Any chatbot** | Copy the prompt, paste the answer back | Nothing |

Your AI writes the plan, the lessons and the cards, corrects what you say, plays the other person in a roleplay, and answers in the chat. Your plan's own limits and rules still apply ([Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://developers.openai.com/codex/noninteractive)).

**How much is left?** The app shows it on every screen. Claude Code and Codex tell how much of your plan is used up, and when it starts again. OpenRouter tells it for the free answers of the day. For every other AI, the app counts the tokens that it used itself. Asking costs no tokens.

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

**Something changed?** Press **Chat with your AI** and say it in your own words and your own language: a presentation next week, shorter sessions, another topic first. Your AI changes the plan at once. What you finished still counts, and one button takes the change back. You can also ask how to say something, or for sentences to practise every day.

![The chat next to the plan: the learner has to present a project next week, and the answer of the AI lists two new topics, two new cards and a button that takes it back](docs/images/chat.jpg)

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
| The text of your talks, answers and chat messages | The company behind the AI you chose. With Ollama or LM Studio: nowhere | When you ask for a plan, a lesson, a correction, cards or a roleplay, or write in the chat |
| Your voice | Google (Chrome), Microsoft (Edge) or Apple (Safari) | Only while the *browser* writes down what you say. With the natural voice installed, or when you type, your sessions stay with you. The microphone of the chat always uses the browser, and then it asks you first |
| Video searches | YouTube | When you look for or play videos of real people |
| The question how much of your AI is used up | The company behind it, for Claude Code, Codex and OpenRouter | While a page of the app is open, after a request and every ten minutes |
| The question which version is the newest | GitHub | Once a day. You can turn it off in the settings |
| Your plan, your cards and the text of your talks | The folder you chose | Only if you turn on sync. Recordings and the chat are never included |
| What your phone and your computer say to each other | Through Cloudflare or ngrok, who could read it. With Tailscale, only your own devices can | Only while the phone link is on |

There is no account, no tracking and no server of ours. Everything is in one folder, `~/.learnwithyouragent`. Copy it to move, delete it to start again.

If you connect Claude with a key, the app starts with Claude Opus 5.6. Anthropic keeps what you send to this model for 30 days, and when a safety filter stops a request, another Claude model may answer it. You can choose another model in the settings.

## Status

Version 0.6, December 2026. Built and used on Windows 11 with Chrome, Edge, Claude Code and Codex. The tests also run on macOS and Linux. The prompt for your AI was tried on Windows too: Claude Code did all of it, from the download to the open app, and Codex set up an app that was already there.

**Not tried by a person yet:** a Mac, a Linux desktop, the button that installs Claude Code, the sign-in with ChatGPT and OpenRouter, the keys, Ollama and LM Studio, Tailscale and Cloudflare Tunnel, and the update button outside of Windows. The tests use stand-ins for them. The Spanish, French, German and Arabic texts were written by an AI, and nobody who grew up with these languages has read them. If you try or read one, please [open an issue](https://github.com/Guilhermennf/learnwithyouragent/issues), also when it works.

**What comes next**

1. Use it every day for a month, with a few other people, and fix what gets in the way.
2. More ready-made lessons: other jobs, other languages, and natural voices for them.
3. Pronunciation: which *sound* was hard to understand, not only which word.
4. An easier way to use it on the phone.

## Contributing

A clearer sentence in a lesson or a better translation is a good first change, and needs no code. Start with [CONTRIBUTING.md](CONTRIBUTING.md). There are many good projects like this one, and some may fit you better: [this page](docs/similar-projects.md) compares them.

## Licence

[MIT](LICENSE). Not connected to Anthropic, OpenAI, Anki or any AI company.
