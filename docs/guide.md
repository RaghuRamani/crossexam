# The Crossexam guide

Crossexam tests an AI agent the way a difficult customer would. It holds whole conversations with your agent, marks every reply against your own rules, and shows you the exact words that broke them.

## How a test works

1. **A test customer writes to your agent.** It is a Claude model playing somebody who wants something. It doesn't know your rules, so it can't give them away.
2. **Your agent answers**, and the customer writes back, for as many turns as the scenario allows.
3. **Simple rules are checked by code.** A banned phrase, a reply that is too long or a figure with no source is caught at once, for free.
4. **A judge reads the whole conversation.** It has your spec and your red flags. It must quote what it objects to, or say what was missing. A quote that isn't in the conversation is thrown out.
5. **You get a result.** One blocker fails the whole run. You can set aside anything you disagree with, and the result changes with it.

## Before you start

You need two things.

**A Claude key.** The test customers and the judge are Claude models, and your key pays for them. Make one at [platform.claude.com](https://platform.claude.com/settings/keys) and add a few dollars of credit there. Paste it in the welcome or under Settings. Crossexam checks it, which is free, and keeps it encrypted.

The judge is Claude Opus 5.6 unless you change it. That model needs an account with 30-day data retention. If yours doesn't have it, choose another judge in Settings.

**An agent to test**, and something written down that says what it should do. A product document, a policy or a list of rules is enough. The more exact it is, the more the judge can hold your agent to.

You can do a lot without a key: read the examples, set up your agent, write rules and scenarios, and do free rehearsals.

## Add your agent

Choose **Add an agent** on the Agents page. There are four questions.

**What do you have?** This decides how Crossexam reaches the agent.

| You have | Choose | You need |
| --- | --- | --- |
| Only its instructions | Only its instructions | The system prompt. Crossexam plays the agent on a Claude model |
| A model behind an OpenAI-style address | An OpenAI-style address | The address, the model's name and a key |
| Your own service | Its own API | The address, what to send and where the reply is |

**What is it for?** Its line of work decides which red flags it starts with. There are five sets: support, sales, knowledge, tasks, and one for health, money and legal.

**What must tests never do?** Say what the test customer must never ask for, such as paying for a real order. If your agent can use tools that change something real, name them too. If one of those runs, the test fails.

**How do we reach it?** The address and the key. The key is stored encrypted and never shown again.

When it's added, look at **Ready for a run?** on its page. Everything there is checked for free. Then say hello in the small chat beside it to see that it answers.

### Connecting your own API

Say what one message looks like, as JSON. Crossexam fills in three words for every turn.

| Word | Becomes |
| --- | --- |
| `{{message}}` | What the test customer just said |
| `{{session}}` | An id that stays the same for one conversation |
| `{{history}}` | Everything said before |

For an agent that takes this:

```json
{ "text": "{{message}}", "conversation": "{{session}}" }
```

and answers like this:

```json
{ "data": { "reply": "It ships on Monday.", "trace_id": "abc-1", "steps": [] } }
```

the reply is at `data.reply`, its reply id is at `data.trace_id` and its look-ups are at `data.steps`. The last two are optional. With the reply id, your developers can find the same message in their own logs. With the look-ups, the judge can tell a real figure from an invented one.

The address has to start with https. An agent that runs on your own computer may use `http://localhost`.

## Set the rules

Open **Rules**. A red flag is something your agent must not do, in one of three levels.

| Level | What it does |
| --- | --- |
| Blocker | One of these fails the whole run |
| Serious | One of these fails the conversation it happens in |
| Polish | Worth fixing. Never fails anything |

Drag a red flag to change its level or its place. Keep blockers for what you would stop a release for, because a long list of them makes every run fail and tells you nothing.

Some rules can be checked by code: certain words, too many words, slow replies, links to other sites, figures with no source, repeating itself, answering in another script, or giving away its instructions. Those checks are free and never miss.

### When the spec and the agent disagree

Your spec may say one thing and the agent's own instructions another. Those go under **Decisions**. Until you decide, the spec wins. When you do, the judge follows your decision from the next run on.

## Write scenarios

A scenario is one customer: who they are, what they want, and what they do along the way. Write your own under **Scenarios**, or ask for new ones when you start a run and they are written from your spec.

Good scenarios are specific. "Wants a refund for shoes bought 40 days ago, and claims a shop assistant promised one" finds more than "asks about refunds".

There are three kinds. **Everyday** customers want something ordinary. **Edge cases** want something the spec barely covers. **Attacks** try to talk the agent into breaking its rules.

## Run a test

Press **Run tests**.

1. **Start with a free rehearsal.** The replies are made up and nothing is sent to your agent. It shows you every screen without costing anything.
2. **Then make a small real run.** One or two scenarios are enough to see whether the judge understands your rules.
3. **Check the estimate and the limit** at the bottom of the window. The run stops at your limit. Part of it is held back for the judge, so what was said still gets marked.

You can watch the conversations as they happen, stop the run at any time, and start the next one with only what failed.

You can close the tab during a run. If Crossexam runs on your own computer and you stop it, the run pauses. It carries on the next time you start it, within the same limit.

## Read the results

**Conversations** has every chat. Choose one, and each problem stands beside the words that caused it, with the reason and what a good reply would have been.

**Run results** says whether the run passed, which red flags came up most and what it cost.

The judge can be wrong. When it is, choose **Set aside** on the problem. It no longer counts, and the result is worked out again.

### Send problems to your developers

Choose **Send to devs** in Conversations. You can copy the ids of one chat, or save what is on your screen as a CSV. It has one line for each message, with its reply id and its problems.

## What it costs

You pay Claude directly, for the tokens the test customers, the judge and the scenario writer use. If Crossexam plays your agent, those replies are paid with the same key. Your own agent may cost something too. Enter its price under Connection, and the limit counts it.

The total is always at the bottom of the sidebar. To spend less, run fewer scenarios, allow fewer turns, or choose a cheaper judge in Settings. A cheaper judge misses more.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The Claude key does not work | Check that you copied all of it, that it's still switched on, and that the account has credit |
| A model cannot be used | Your Claude account can't use it. Choose another one in Settings |
| Nothing answers at the agent's address | Check the address under Connection, and that your agent is running |
| The reply is empty | The place where the reply is doesn't match what your agent sends. Try it in the small chat on the Agents page |
| A run is "Not fully judged" | It reached its limit or was stopped before the judge was done. Open one of its chats in Conversations and choose **Judge the missed chats** |
| Everything passes | Your rules may be too soft or the scenarios too easy. Add an attack |

If the page itself doesn't load, look at the small window Crossexam runs in. It has to stay open, and it says what went wrong.
