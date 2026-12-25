# Crossexam

A testing suite for AI agents. Test customers hold full conversations with your agent. Code and a strict judge then mark every reply against your own rules, and quote the exact words that broke them.

The link opens straight into the app. It comes with three invented agents and scripted example runs, so there is something to look at. The chats, the judge's findings and the costs in those were written by hand and say so in the app. The automatic checks and the scoring on them are the real code. Visitors can read what is on show and change nothing. The owner signs in to add agents and start real runs.

## The five pages

| Page | What it is for |
| --- | --- |
| Conversations | Every chat, live or past. The problem, the exact words and the reason sit beside it. Search, filter, set a problem aside, and send ids or a CSV to developers. |
| Run results | Passed or failed, how often each red flag was raised, and what it cost. |
| Scenarios | The customers: who they are, what they want and what they do. Write them, or have them written from the spec. |
| Rules | Red flags in three levels, dragged into order. Decisions, for when the spec and the agent's own instructions disagree. |
| Agents | A profile of each agent: is it ready, what it is held to, what tests must never do, how it is reached, and a small chat to try it. |

## What it tests

| Kind of agent | What you give it |
| --- | --- |
| Only its instructions | A prompt and a Claude model. The suite plays the agent. |
| An OpenAI-style address | An address, a model name and a key. |
| Its own API | The request to send, and where to find the reply, tool results and reply id. |

New agents start with red flags for their line of work: support, sales, knowledge, tasks, or health, money and legal.

## How it works

1. A run starts one Durable Object, a small server that belongs to that run alone.
2. An alarm wakes it. Up to four conversations each move one step: the test customer writes, the agent answers, code checks the reply.
3. The step is saved to the database and sent to every open tab. The next alarm is set.
4. When a conversation ends, the judge reads it against the spec and must quote what it objects to. A quote that is not in the transcript is thrown out.
5. One blocker fails the run. Anything the owner disagrees with can be set aside, and the result changes with it.

Every run has a spending limit. The judge's share is kept back from the start, so what was said still gets marked when the money runs short or the run is stopped. A free rehearsal goes through all of it with made-up replies.

## Where things are

| Folder | What is in it |
| --- | --- |
| `engine/` | The testing itself: test customer, judge, automatic checks, scoring, budget, connections. Knows nothing about Cloudflare. |
| `worker/` | The API, sign-in, encryption, database access and the Durable Object. |
| `src/` | The app: pages in `app/`, shared parts in `ui/`, styles in `style/`, everything without a screen in `lib/`. |
| `shared/` | Types, the shape of every request, and `brand.ts` with the name. |
| `migrations/` | The database tables and the sample agents. |
| `tests/` | Unit tests, and an end-to-end test of the real server with a stand-in for Claude. |

## Run it on your computer

You need Node 22 or newer. To try everything for free, with a stand-in for Claude:

```bash
npm install
npm run pretend
```

It prints the address, the passcode and the address of a pretend agent.

To work on it with the real models, copy `.dev.vars.example` to `.dev.vars`, fill it in and run `npm run dev`.

```bash
npm run check      # types
npm test           # unit tests
npm run test:e2e   # the whole server, with the stand-in
```

## Put it online

```bash
npm run go-live
```

This logs you in to Cloudflare, creates the database, publishes the app and asks for your passcode and Claude key. Cloudflare's free plan is enough. Models are paid for by your own Claude key: by default the test customers use Claude Haiku 5.5 and the judge uses Claude Opus 5.6, which needs an account with 30-day data retention. Both can be changed in Settings.

After that, `npm run deploy` publishes a new version.

The sample agents are added once, when the database is created. To change or delete them on a live site, do it there while signed in.

## Safety

- Only the owner's signed cookie can change anything or spend money. Five wrong passcodes lock an address out for 15 minutes.
- Agent keys are encrypted, tied to one agent, and never sent to the browser. Changing an agent's address removes its key.
- New agents and runs are private until you show them.
