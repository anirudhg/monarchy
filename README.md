# Monarchy

A private personal finance tracker that runs entirely on your device.

- **On-device only.** Transactions are stored in your browser. There is no server and no account.
  A Content Security Policy stops the app from sending data anywhere, except the one address
  optional AI categorizing uses (below).
- **Works offline** and installs to the iPhone home screen (Safari → Share → Add to Home Screen).
- **Updates only when you tap "Update".**
- Imports CSV/OFX statement exports. _(in progress)_

## What AI sees

AI categorizing is optional: it runs only when you ask, with your own Anthropic API key. It sends
only this to the Anthropic API (`https://api.anthropic.com`), all from one module,
[`src/ai/categorize.ts`](src/ai/categorize.ts):

- **Sent:** each new merchant name, with the bank's category for it; up to about 50 of your
  categorized merchants with their sub-categories, as examples; the category list with its definitions.
- **Only when you start an accuracy check in Settings:** up to 200 merchants you've already
  categorized, with the bank's category for each (not your answer: that's what's being checked).
- **Never sent:** amounts, dates, raw bank descriptions, accounts, notes, or anything else.

This is the one list. Adding anything to it needs a decision record and sign-off first
(decisions [0008](docs/decisions/0008-ai-categorization-privacy-exception.md),
[0012](docs/decisions/0012-ai-past-filings-as-examples.md) and
[0014](docs/decisions/0014-ai-accuracy-check.md)).

Live app: https://anirudhg.github.io/monarchy/

## Development

Requires Node 22.

```sh
npm ci
npm run dev       # local dev server
npm run check     # everything CI runs
```

See [`CLAUDE.md`](CLAUDE.md) for conventions, [`PLAN.md`](PLAN.md) for status and
[`docs/decisions/`](docs/decisions/) for why things are the way they are.
