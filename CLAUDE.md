# Monarchy

Private, on-device personal finance tracker. A static PWA, used mainly on an
iPhone and installed to the home screen. Financial data never leaves the device.

Read `PLAN.md` first: it says what's done and what's next. Requirements live in
`docs/requirements.md` (summarizing the product spec it links to); settled decisions in
`docs/decisions/`.

## Commands

- `npm run check`: everything CI runs (format, lint, typecheck, unit, build, e2e). Must pass before every push.
- `npm test` / `npm run test:watch`: unit tests (Vitest, jsdom)
- `npm run e2e`: Playwright against the production build on an emulated iPhone, in Chromium and in
  WebKit (Safari's engine). Needs `npm run build` first.
- `npm run lint`, `npm run typecheck`, `npm run format`
- `npm run dev`: dev server (no CSP in dev; the CSP is injected at build time)

## Working agreement

1. **Plan in chat first.** Post a short plan (about 5 lines) and wait for "go".
   For a big UX decision (a new screen, sheet or flow, or a change to how one works), first
   look up common mobile UX patterns for it, and say in the plan which ones it follows, with sources.
2. **Tests first** for logic: write failing tests, then implement.
3. Run `npm run check` until green.
4. **Review happens in chat.** A message that needs anything from the user starts with
   **Needs you**: a numbered list of at most 3 asks (a decision, a check on the phone, "ship it?"),
   each answerable in a word. Phone checks are listed one per line, to answer ✓ or ✗. Then a
   short summary: what changed and test results, in a few bullets. No ask goes anywhere else.
5. **Push only after the user says "ship it".** Push to `main`, which deploys to GitHub Pages.
6. Update `PLAN.md` (and a decision record if a decision was made) in the same change.
7. **Before any UI change, read `docs/ios-traps.md` and `docs/design-guide.md`.** Build screens
   from the guide's parts (the design check in `npm run test` enforces it) and handle the iPhone
   traps the change touches. A fix for a new iPhone problem adds a row to `docs/ios-traps.md` and
   a test in `e2e/ios.spec.ts` where a browser can show it. Take screenshots for checks in WebKit.
8. **Before writing any on-screen text, follow `docs/content-guide.md`.** The copy check in
   `npm run test` enforces it. When the user names or renames something, use their word exactly
   and add the old one to `RETIRED` in `build/copy.ts`.
9. **Keep to what the user decided.** Before proposing a change to something already settled,
   check `docs/decisions/` and `PLAN.md`; if a plan reverses a decision, say so plainly.

Commits: small, one logical change each, Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`, `ci:`).

## Security rules (non-negotiable)

- **Never loosen the CSP** (`security/csp.ts`). `connect-src` is `'self'`, plus exactly
  `https://api.anthropic.com` and `https://api.openai.com` for AI categorizing (decisions 0008, 0034). Trusted Types stay required. No third-party
  scripts, fonts, analytics or CDNs. `security/csp.test.ts` and `e2e/app.spec.ts` enforce this;
  never edit those tests to make a change pass. A change needs a decision record and explicit user sign-off.
- **Never auto-activate updates.** `registerType: 'prompt'`, `skipWaiting: false`.
- **No real financial data in the repo.** Test fixtures must be scrambled. Statement files
  (`*.csv`, `*.ofx`, `*.qfx`, any case) are gitignored outside `fixtures/` directories.
- Add a runtime dependency only with a stated reason: every dependency runs with access to the user's data.
- Pin GitHub Actions to commit SHAs.
- **AI privacy exception (decisions 0008, 0012, 0034):** only what the README's "What AI sees" lists may ever
  be sent, through one module, with every safeguard in 0008 and 0012. Nothing else goes off the device.
  Adding to that list needs a decision record and explicit user sign-off.
- **Shared origin (decision 0009):** never publish another GitHub Pages site from this account.
- **Household scoping:** every record has `householdId`, and every query filters on it.

## Code conventions

- TypeScript strict, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No `any` and no `as` casts
  without a comment saying why.
- **Money is integer minor units (cents)**, never floats. Convert only when parsing and displaying.
  See `docs/decisions/0006-money-as-integer-minor-units.md`.
- Keep finance logic (money, parsing, dedup, categorization) as pure TypeScript with no DOM/React,
  so it's easy to unit test. UI components stay thin.
- Inject browser APIs (storage, fetch) as parameters with defaults, so tests can pass fakes.
- Mobile first: 44px minimum touch targets, respect safe-area insets, no horizontal scroll.
- No explanatory notes or footnotes: if a screen needs explaining, change the screen.
- In chat, answers are short and use the names on screen, not code names.

## Layout

- `src/app/`: app shell and styles
- `src/ai/`: the one module that talks to the Anthropic or OpenAI API (decisions 0008, 0012, 0034). Nothing else may.
- `src/pwa/`: service worker registration, the tap-to-update banner and the Trusted Types policy
- `src/domain/`: pure finance logic and types (money, model, default categories). No DOM, no storage.
- `src/import/`: pure CSV parsing, statement formats, merchant cleanup, dedup planning, coverage
- `src/storage/`: IndexedDB schema, migrations and repositories
- `security/`: CSP definition and its tripwire tests
- `build/`: build-time helpers (version info)
- `e2e/`: Playwright tests (run against `vite preview`)
- `docs/`: requirements and decision records
