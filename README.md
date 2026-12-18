# Monarchy

A private personal finance tracker that runs entirely on your device.

- **On-device only.** Transactions are stored in your browser. There is no server and no account.
  A Content Security Policy stops the app from sending data anywhere, except the one address
  optional AI categorizing uses (below).
- **Works offline** and installs to the Home Screen: on iPhone, Safari → Share → Add to Home Screen;
  on Android, Chrome's Install.
- **Updates only when you tap "Update".**
- Imports CSV statements from Chase, Amex and Wells Fargo, and from any other bank once you say
  which column is which.

## What AI sees

AI categorizing is optional: it runs only when you ask, with your own API key: Anthropic's,
using Claude Haiku (its cheapest model), or OpenAI's, using GPT-6 Luna (its most efficient).
It sends only this, to the Anthropic API (`https://api.anthropic.com`) or the OpenAI API
(`https://api.openai.com`), whichever key you added, all from one module,
[`src/ai/categorize.ts`](src/ai/categorize.ts):

- **Sent:** each new merchant name, with the bank's category for it; up to about 50 of your
  categorized merchants with their sub-categories, as examples; the category list with its
  definitions, without Transfers. Every name is checked on the way out: any word with a
  reference number, date, amount or account ending is dropped, and so are reference fields
  (decision [0027](docs/decisions/0027-what-ai-sees-enforced.md)).
  A payment between people (Zelle, Venmo, Cash App, a wire or ACH) is sent as its kind only,
  such as "Zelle payment".
- **Never sent:** amounts, dates, raw bank descriptions, accounts, notes, who was paid, or
  anything else.

This is the one list. Adding anything to it needs a decision record and sign-off first
(decisions [0008](docs/decisions/0008-ai-categorization-privacy-exception.md),
[0012](docs/decisions/0012-ai-past-filings-as-examples.md) and
[0034](docs/decisions/0034-openai-as-a-second-ai-provider.md)).

Live app: https://anirudhg.github.io/monarchy/ (recommended on mobile)

## Development

Requires Node 22.

```sh
npm ci
npm run dev       # local dev server
npm run check     # everything CI runs
```

See [`CLAUDE.md`](CLAUDE.md) for conventions, [`PLAN.md`](PLAN.md) for status and
[`docs/decisions/`](docs/decisions/) for why things are the way they are.
