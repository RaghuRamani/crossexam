# Privacy and safety

This is about Crossexam on your own computer. The last part covers what is different when you put it online.

## What is sent, and where

| What | Goes to | When |
| --- | --- | --- |
| The customer's story and the conversation so far | Claude | For every message a test customer writes |
| Your spec, red flags, decisions and the whole conversation, with the look-ups your agent reports | Claude | When the judge reads a conversation |
| Your spec and red flags | Claude | When you ask for new scenarios |
| Your agent's instructions and the conversation | Claude | Only if Crossexam plays your agent |
| The test customer's messages | Your agent's address | For every turn |
| Your Claude key | Claude | With every request to Claude |
| Your agent's key | Your agent's address | With every request to your agent |

Nothing else about your work leaves your computer, and Crossexam collects no usage statistics. The first start fetches the packages it is built from, from npm.

What Claude keeps is decided by your own Claude account. The judge is Claude Opus 5.6 unless you change it, and that model only works for accounts with 30-day data retention.

## What is kept on your computer

Everything is in `.crossexam` in your home folder, and only your account on the computer can open it.

| What | Where | Protected by |
| --- | --- | --- |
| Your Claude key and your agents' keys | `data` | Encryption. They are never shown again after you type them |
| Agents, specs, rules, scenarios, conversations and results | `data` | Your account. They are not encrypted |
| What unlocks the keys, and what signs your browser in | `keys.json` | Your account |

Somebody who can use your account on this computer can open all of it, keys included. To make a backup, stop Crossexam and copy the whole folder. Keep the copy as safe as the keys in it.

## What protects your agent

- **What tests must never do.** You write it once for each agent. Every test customer gets it as an order.
- **Tools that change something real.** Name them, and a run fails if your agent reports that it used one. Crossexam can only notice this afterwards. It can't stop your agent, so point it at a test version whenever there is one.
- **Addresses.** An agent's address has to start with https. Only an agent on your own computer may use http. If you change an address, its key is removed, so it can't go to the wrong place.

## What protects your money

- Every run has a limit in dollars, and it stops there. Part of it is held back for the judge.
- Before a run starts you see an estimate.
- Rehearsals, readiness checks and the rules checked by code cost nothing.
- Prices are built in and can go out of date. Your bill is on your Claude account, and you can set a monthly limit there as well.

## What protects the app

- It only listens on your own computer. Others on your network can't reach it.
- Each start makes a new code that signs your browser in and stops working when Crossexam stops. The browser stays signed in for 30 days.
- A browser that isn't signed in sees only the examples. It can't change anything or spend money.

## If you put it online

- You sign in with a passcode you choose. Five wrong ones lock an address out for 15 minutes.
- Visitors can read what you show them. They can't change anything or spend money.
- New agents and runs are private until you show them.
- The data is in your own Cloudflare account. Keys are encrypted there, and what unlocks them is one of its secrets.
