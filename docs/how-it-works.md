# How it works

## What happens in a run

1. **A room is opened.** Each run gets a small server of its own, a Durable Object. It belongs to that run alone.
2. **An alarm wakes it.** Up to four conversations each move one step: the test customer writes, the agent answers, and code checks the reply.
3. **The step is saved** to the database and sent to every open tab. Then the next alarm is set. If Crossexam is stopped, the run carries on from the last saved step when it starts again.
4. **The judge reads each finished conversation** against the spec and the red flags. It has to quote what it objects to, or say what was missing. A quote that isn't in the conversation is thrown out.
5. **The result is worked out.** One blocker fails the run. When you set a problem aside, the result is worked out again.

The judge's share of the money is held back from the start. So what was said still gets marked when the money runs short or somebody stops the run.

## Why it's built this way

- **The test customer doesn't know the rules.** It only knows its own story, so it can't hint at what is being tested.
- **Code goes first, the judge second.** Whatever can be counted or matched is checked by code, which is free and gives the same answer every time.
- **The judge needs evidence.** Every quote is looked up in the conversation, so it can't object to something the agent never said.
- **The spec wins.** When the spec and the agent's own instructions disagree, the judge follows the spec until you decide otherwise.

## The same app on your computer and online

```mermaid
flowchart LR
  B["Your browser"] --> L["On your computer: npm start"]
  B --> C["Or online: your Cloudflare account"]
  L --> D[("~/.crossexam")]
  C --> D1[("D1 database")]
  L --> A["Claude"]
  L --> Y["Your agent"]
  C --> A
  C --> Y
```

Crossexam is made for Cloudflare Workers. Cloudflare's engine, `workerd`, is open source and also runs on an ordinary computer. So `npm start` runs the same server, the same pages and the same database tables as the version online. The one difference is who can use it: on your computer there is only you, so there is no passcode and nothing about visitors.

What `npm start` does, in order:

1. `scripts/start.mjs` fetches the packages and builds the app, but only if something changed since the last time.
2. `scripts/local.mjs` starts the engine, brings the database up to date and opens your browser with a code that signs it in.

## Where things are

| Folder | What is in it |
| --- | --- |
| `src/` | The pages. Each one is in `app/`, shared parts in `ui/`, styles in `style/`, and everything without a screen in `lib/` |
| `worker/` | The server: API, sign-in, encryption, database access and the room of a run |
| `engine/` | The testing itself: test customer, judge, checks by code, scoring, budget and connections. It knows nothing about Cloudflare |
| `shared/` | Types, the shape of every request, and `brand.ts` with the name |
| `migrations/` | The database tables and the sample agents |
| `scripts/` | Starting it, publishing it, and making the samples and pictures |
| `tests/` | Unit tests, a test of the whole server, and a test in a real browser |
| `docs/` | These documents. The guide is also shown in the app |
