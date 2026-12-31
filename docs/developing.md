# For developers

You need [Node](https://nodejs.org/en/download) 22 or newer.

| Command | What it does |
| --- | --- |
| `npm start` | Runs Crossexam for real use, with your data in `~/.crossexam` |
| `npm run dev` | Runs it for changing the code. Pages update as you save |
| `npm run pretend` | Runs it with a stand-in for Claude, so everything can be tried for free |

`npm run pretend` prints the address, the passcode and the address of a pretend agent. For `npm run dev`, first copy `.dev.vars.example` to `.dev.vars` and fill it in.

`npm start` listens to three settings: `PORT` for another address, `CROSSEXAM_HOME` for another data folder, and `CROSSEXAM_NO_BROWSER=1` to print the link instead of opening it.

## Test it

| Command | What it checks |
| --- | --- |
| `npm run check` | Types |
| `npm test` | The engine, the judge's evidence rule and the checks by code |
| `npm run test:e2e` | The whole server: sign-in, runs, limits, encryption and the CSV |
| `npm run test:browser` | `npm start` and the pages in a hidden Chrome: the welcome, a wrong key, a rehearsal, and a run that carries on after stopping |

All of them use a stand-in for Claude and cost nothing. The last one needs Google Chrome. If a page looks different after a change, `npm run pictures` takes the pictures in the README again.

## Publish a new version

Push to `main`. The download button in the README always gives what is there.

## Put it online

Crossexam also runs as a site on your own Cloudflare account. The free plan is enough. You use the same pages from any browser, and visitors can look at what you show them.

`wrangler.jsonc` has the id of the author's database. For your own site, first change `database_id` to `local-until-published`. Then:

```bash
npm install
npm run go-live
```

This logs you in to Cloudflare, creates the database, publishes the site and asks you to choose a passcode. Sign in with it, and the welcome asks for your Claude key. After that, `npm run deploy` publishes a new version.

The sample agents are added once, when the database is created. To change or delete them on a live site, do it there while signed in.
