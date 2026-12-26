# Writing a pack

A pack is a folder with one `pack.json`: a subject, a language and a list of topics. It is how the app learns a new subject. No code is needed.

## 1. Create the file

`packs/spanish-for-support-teams/pack.json`:

```json
{
  "id": "spanish-for-support-teams",
  "title": "Spanish for support teams",
  "description": "Calm angry customers, explain fixes and write follow-ups.",
  "target": { "code": "es-MX", "name": "Spanish" },
  "purposes": ["work"],
  "voice": "af_heart",
  "topics": [
    {
      "id": "angry-customer",
      "title": "Calm an angry customer",
      "group": "Every day",
      "outcome": "Lower the tension in the first 30 seconds of a call",
      "lesson": null
    }
  ]
}
```

- `id` is the folder name. Topic ids must be unique and must not change later, because plans and cards point to them.
- `target.code` picks the browser voice and the speech recognition language.
- `purposes` says for whom the pack is: `software`, `interview`, `work`, `travel`, `daily` or `exam`. People choose from the same list on the first screen, and a plan takes its topics from the packs that fit. One topic can have a `purpose` of its own, when it is only for a part of them.
- `outcome` is something a person can do out loud, and starts with a verb.

## 2. Let your AI write the lessons

```powershell
npm run pack -- spanish-for-support-teams
```

This asks the AI that you use in the app for every topic where `lesson` is `null`: one request per topic. The answers are saved in `pack.json`. **Read every lesson before you share the pack.** Models get facts wrong, and a learner will repeat what they hear.

## 3. Record the voice (optional)

```powershell
npm run pack -- my-pack --audio
```

This needs the natural voice (install it in **Settings**, or with `npm run voice`) and `ffmpeg`. It writes one MP3 per line and `marks.json` with the time of every sentence. The bundled natural voice only speaks English, so skip this step for other languages. The learner's browser reads those lessons.

## 4. Check it

```powershell
npm test
```

The tests check the rules the app relies on: a lesson opens with a `title` scene and ends with a `recap`, both columns of a `compare` scene have the same length, and every line has a recording if the pack has audio.

## What a lesson contains

| Part | Used for |
|---|---|
| `scenes` | The video. Each scene has a `kind` (`title`, `points`, `flow`, `compare`, `code`, `quote`, `recap`), what is on screen, and `say`, what the narrator says. `pictures` can name one drawing for each item, for the cartoon and 3D styles. Without it, the words decide. The names are in [`src/shared/pictures.ts`](../src/shared/pictures.ts). |
| `phrases` | Sentences to shadow. The learner can keep them as cards. |
| `talk` | The speaking task, with cue words. |
| `roleplay` | A partner that the AI plays, with an opening line and three goals. |
| `followUps` | Questions a colleague or an interviewer would ask next. |

The full shape is in [`src/shared/schema.ts`](../src/shared/schema.ts), and the writing rules that the AI gets are in [`src/core/prompts.ts`](../src/core/prompts.ts).
