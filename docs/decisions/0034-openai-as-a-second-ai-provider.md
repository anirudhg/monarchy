# 0034. OpenAI as a second AI provider

**Status:** Accepted (2026-12-18). Product and security decision by the user, who signed off in
chat on the app also sending to the OpenAI API, and chose one provider at a time. Amends
[0008](0008-ai-categorization-privacy-exception.md).

## ⚠️ What this changes

Before: the app could send data to exactly one outside address, `https://api.anthropic.com`.
After: **it can send to exactly two, `https://api.anthropic.com` and `https://api.openai.com`**,
and only to the one whose key you added. Nothing else changes about what's sent.

## Context

The user wants people who use OpenAI to add an OpenAI key instead of an Anthropic one.
OpenAI's docs (checked 2026-12-18):

- ChatGPT **Pro** and **Business** include monthly API credits ($100 to $500), claimed in
  the API platform's Billing ([API credits for ChatGPT subscribers](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)).
  Plus, Go and Free don't. Anyone else buys prepaid credit: $5 at least, with auto-reload on
  by default ([prepaid billing](https://help.openai.com/en/articles/8264644-how-can-i-set-up-prepaid-billing)).
- **GPT-6 Luna** (`gpt-6-luna`) is "our most efficient model for focused, high-volume tasks":
  $0.10 per million input tokens and $0.50 per million output, reasoning effort down to `none`,
  Structured Outputs and streaming ([model page](https://developers.openai.com/api/docs/models/gpt-6-luna)).
- API data isn't used for training; abuse-monitoring logs are kept up to 30 days
  ([your data](https://developers.openai.com/api/docs/guides/your-data)).
- A key can carry its own monthly hard spend limit, set when it's created
  ([spend limits](https://developers.openai.com/api/docs/guides/spend-limits)).

## Decision

- **One provider at a time.** Set up AI asks Claude or OpenAI, then shows that provider's
  steps. A new key replaces the last one, whoever's it was; Remove deletes it and the choice.
  A key saved before this change is Anthropic's.
- **The same allowlist for both** (README, "What AI sees"), built once in the one module,
  `src/ai/categorize.ts`: the OpenAI request carries the same instructions and the same
  message as the Claude one, checked by a test.
- **The OpenAI request** goes to the Responses API (`/v1/responses`), which the ChatGPT credits
  cover, with GPT-6 Luna, `reasoning.effort: none`, a strict JSON schema whose answers can only
  be the sub-category codes or "unsure", no tools, `store: false` (no response kept for later)
  and `prompt_cache_retention: in_memory` (no day-long prompt cache). A reply counts only once
  `response.completed` arrives; a cut-off one is discarded.
- **Every safeguard in 0008 applies to OpenAI too:** off until a key is added; the CSP allows exactly
  this one more origin, only in `connect-src`, and its tripwire tests name both; the key is
  only ever sent in OpenAI's `Authorization` header, never logged, shown (only its last 4),
  exported or put in an error; `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`;
  errors never repeat the reply. OpenAI needs no extra header for a browser request.
- **Recommended key setup:** a key called Monarchy with a monthly hard limit ($1 since v0.76.0), and
  auto-reload off when buying credit.

## Known residual risks

- **The exfiltration risks of 0008 now apply to two hosts.** Injected code could send data to
  `api.openai.com` with an attacker's own key, or ask OpenAI's hosted tools (web search, code
  interpreter) to carry it out, even with the user's key. Our own requests never turn on tools,
  but the CSP can't tell requests apart. Accepted, as in 0008, with the same mitigations.
- Merchant names and categories sent to OpenAI are subject to OpenAI's API data policies.

## Consequences

- `security/csp.ts`, `security/csp.test.ts` and `e2e/app.spec.ts` allow and check both origins,
  and CLAUDE.md's security rules name both.
- Settings shows "Claude key" or "OpenAI key" with its last 4 characters.
- The stateless proxy in 0008's "Possible future fix" would now close both routes.

## Addendum (v0.75.0): asking before a key goes

The user asked to be warned before one key replaces another, and for an "are you sure" before
Remove. Neither provider shows a key again after it's created, so a removed or replaced key
can't be got back here; only a new one can be made.

- **Remove** in Settings opens a sheet, "Remove your Claude key?" (or OpenAI), with Remove key
  and Keep it, like "Delete this rule?". Nothing changes until Remove key.
- **Set up AI** checks the key first, then, if a key is already saved (Set up AI open in another
  tab), asks "Replace your Claude key ••••1234 with this OpenAI key?" with Replace key and Keep
  it. Keep it leaves the saved key as it was.
- **v0.76.0:** the key is pasted into the Key field and saves at once; the page no longer reads
  the clipboard (docs/ios-traps.md). The recommended limit is $1 a month for either provider, not
  $3: the user's call, as categorizing merchants costs far less.
- GPT-6 Luna stays: the user asked for an OpenAI model like Haiku, and it is one: the same
  price per token as Claude Haiku 5.5 ($0.10 in, $0.50 out per million) and OpenAI's model for
  high-volume tasks, where GPT-6.1 Terra costs ten times as much.
