# Crossexam

Crossexam is a web app that tests an AI agent before your customers do. Test customers hold whole conversations with your agent, a strict judge marks every reply against your own rules, and you see the exact words that broke them.

**[Look around the live site](https://crossexam.raghu18767.workers.dev)**. It has three example agents with finished test runs, and there is nothing to install. To test your own agent, download Crossexam:

<a href="../../archive/refs/heads/main.zip"><img src="docs/pictures/download.svg" height="52" alt="Download Crossexam"></a>

It runs on your own computer and opens in your browser. Your agents, rules and results are saved on your computer. During a real run, Claude reads the conversations and your rules, because Claude models play the test customers and the judge. You need your own Claude key for that.

<img src="docs/pictures/conversations.png" width="820" alt="The Conversations page: a list of chats, one chat with a sentence marked in it, and the problem beside it">

## Start it

You need [Node](https://nodejs.org/en/download) 22 or newer, a free program that runs web apps. If you don't have it, open its page, download the installer and click through it.

### On a Mac

1. Click **Download Crossexam** above and unpack the file. You get a folder called **crossexam-main**. Put it wherever you like, for example in Documents.
2. In that folder, double-click **Start Crossexam.command**.
3. The first time, your Mac stops it, because it came from the internet. Click **Done**.

   <img src="docs/pictures/not-opened.svg" width="368" alt="The window that says Not Opened, with the button Done">

4. Open **System Settings** from the Apple menu, click **Privacy & Security**, scroll down to Security and click **Open Anyway**. Confirm it once more. You only do this once.

   <img src="docs/pictures/open-anyway.svg" width="520" alt="Privacy and Security in System Settings, with the button Open Anyway">

### On any computer, from a terminal

In the unpacked folder:

```bash
npm start
```

That's all it takes. On a Mac it also skips steps 3 and 4.

The first start fetches what Crossexam needs and takes about a minute. After that it takes a few seconds. Your browser then opens at `http://localhost:47823`, already signed in. A small window with text stays open beside it. Crossexam runs for as long as that window is open.

## Your first test

A short welcome opens, and a list in the sidebar takes you to your first result.

1. **Add your Claude key.** The test customers and the judge are Claude models, and your key pays for them. Make one at [platform.claude.com](https://platform.claude.com/settings/keys). Checking it is free.
2. **Add your agent.** Four questions: what you have, what it's for, what tests must never do, and how to reach it.
3. **Do a free rehearsal.** You see a whole run with made-up replies. Nothing is sent and nothing is spent.
4. **Start a real run.** It stops at the limit you set, which is $0.50 to begin with.

<img src="docs/pictures/welcome.png" width="820" alt="The welcome, with the list of first steps in the sidebar behind it">

No key or agent at hand? Three invented agents with finished example runs are already in there to look around in. Those examples were written by hand, and the app says so.

## What it can test

| You have | What you give it |
| --- | --- |
| Only the instructions | The system prompt. Crossexam plays the agent on a Claude model |
| A model behind an OpenAI-style address | The address, the model's name and a key |
| Your own service | The address, what to send, and where the reply is |

It works for different kinds of agent. Each new one starts with red flags for its line of work: support, sales, knowledge, tasks, or health, money and legal.

<img src="docs/pictures/rules.png" width="820" alt="The Rules page: red flags in three groups, blockers, serious and polish">

<img src="docs/pictures/results.png" width="820" alt="The Run results page: what a run cost, how many conversations passed and which problems came up">

## Good to know

**Who sees your work.** The conversations, your spec and your rules go to Claude, because the models have to read them. The test messages go to your agent. Nothing goes anywhere else.

**Where it's kept.** In a folder called `.crossexam` in your home folder. In Finder choose Go, then Go to Folder, and type `~/.crossexam`. Keys are encrypted there.

**To stop it.** Close the small window with text. If a test is running, it pauses, and it carries on the next time you start Crossexam.

**When there is a new version.** Stop Crossexam, download it here again and use the new folder. Your agents, chats and key stay, because they aren't in that folder. Afterwards you can throw the old one away.

**To remove it.** Move its folder to the Trash, and `~/.crossexam` too if you don't need your work any more.

**What it can't do.** The judge is a model too, so it can be wrong. You can set aside anything you disagree with. Crossexam was tried on a Mac. It should also run on Windows and Linux, but nobody has checked that yet.

## The documents

| Document | What is in it |
| --- | --- |
| [The guide](docs/guide.md) | How to use every page, from the first agent to the results. It's also in the app, under **Guide** |
| [Privacy and safety](docs/privacy-and-safety.md) | What is stored, what is sent, and what protects your agent and your money |
| [How it works](docs/how-it-works.md) | What happens in a run, and how the code is laid out |
| [For developers](docs/developing.md) | Change it, test it, and put it online for others |
