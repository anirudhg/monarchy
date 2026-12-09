# Plan

Status of the work. Update this in the same commit as the work.
Spec: see `docs/requirements.md`.

## Milestone 0: setup ✅

- [x] Tooling, CI, GitHub Pages deploy, strict CSP with tripwires, offline PWA, tap-to-update, persistent storage

## Milestone 1: data foundation ✅

- [x] Money type: integer minor units, exact parsing, formatting
- [x] Data model: households, accounts, categories, sub-categories, transactions, imports
- [x] IndexedDB storage with append-only migrations; fails loudly, never falls back to memory
- [x] Default categories (Monarch-based plus the spec's Children additions), seeded on first launch
- [x] Categories screen and bottom tab bar
- [x] Docs: requirements from spec, decisions 0007 (IndexedDB), 0008 (AI exception), 0009 (shared origin)
- [ ] **Verify** the Monarch default list against Monarch's Settings → Categories (see docs/research/categories.md)

## Milestone 2: import ✅

- [x] Parsers for Chase card, Chase checking and Amex (format detected from the header), with synthetic fixtures
- [x] Merchant normalization
- [x] Duplicate detection (decision 0010): exact keys plus occurrence counter; near matches go to review
- [x] Card payments and transfers auto-tagged so they don't count as spending
- [x] Import screen: multi-file, account picker (suggested from file name), preview, review, summary
- [x] Home: per-account "uploaded through" and "not uploaded yet" months
- [x] Transactions list (read-only), grouped by month
- [ ] Check parsers against real exports on the phone (sign conventions are verified per file; warnings shown)

## Milestone 3: categorization (next)

- [ ] Manage categories in the Categories tab (spec v1.1): create, rename, archive, and delete
      (with a "move transactions to…" step)
- [ ] Bank category → sub-category mapping
- [ ] Rules (merchant, amount range, date range); correction → rule; re-apply to existing
- [ ] Category editing in the Transactions list
- [ ] Settings: flag toggles, AI on/off, API key
- [ ] AI proposal step with every safeguard in decision 0008 (CSP change, Trusted Types)

## Milestone 4: reports

- [ ] Shared filter model (time range, categories, accounts, months, one-offs) carried across reports
- [ ] Your year · Inflow and outflow · Category breakdown · Recurring and subscriptions · Trends
- [ ] Month exclusion and one-off tagging

## Milestone 5: gentle flags

- [ ] Double charges · free trial → paid · upcoming annual charges · category drift · untagged large one-offs

## Later / maybe

Bank sync · budgets · simulation · partner and friends' households · encrypted backups · per-child tags ·
family costs / what matters / quarterly notes reports · more flags · custom domain (0009) ·
**AI proxy** (stateless Cloudflare Worker holding the key and enforcing a fixed request shape; closes the
exfiltration risks in 0008)

## Known issues

- `npm audit` reports moderate advisories in `glob`/`minimatch`, pulled in by
  `vite-plugin-pwa` → `workbox-build`. Build-time only; nothing ships to the device.
  CI audits runtime dependencies only.
