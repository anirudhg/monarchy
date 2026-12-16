# 0022. First run: Home Screen first, then statements

**Status:** Accepted (2026-12-16). The user asked for it as part of the MVP to share with a
friend: an Add to Home Screen indicator, a statements guide like Set up AI, and other first-run
help. The user said not to block on plan approval for it.

## Context

A friend opens a link in Safari. Two iPhone facts make the order matter:

- **A Home Screen app keeps its own storage, apart from Safari's**
  ([WebKit bug 181849](https://bugs.webkit.org/show_bug.cgi?id=181849)). Statements imported in
  Safari aren't in the app added to the Home Screen afterwards.
- **Safari can clear a site's storage after 7 days without a visit; Home Screen apps are
  exempt** ([WebKit](https://webkit.org/?p=10218),
  [Apple forums](https://developer.apple.com/forums/thread/710157)).

iOS has no install prompt: only Safari's Share sheet installs, so web apps show the steps
themselves, and only in a browser tab (`display-mode: browser`). Chrome and Edge offer
`beforeinstallprompt`, which a page can keep for its own Install button. Install promotion
should be dismissible and shouldn't nag
([web.dev: installation prompt](https://web.dev/learn/pwa/installation-prompt),
[web.dev: promoting install](https://web.dev/articles/promote-install)). An empty state works
best when it drives one action and shows how
([Smashing Magazine](https://smashingmagazine.com/2017/02/user-onboarding-empty-states-mobile-apps)).

## Decision

- **Add to Home Screen card** at the top of Accounts while Monarchy isn't opened from the Home
  Screen (`display-mode: standalone`, or `navigator.standalone` on older iOS):
  - iPhone and iPad: says why (Safari may clear the data, and it doesn't move over), then 3
    steps: Share (in the ⋯ menu on iOS 26), Add to Home Screen with Open as Web App left on, and
    opening it from there.
  - Chrome or Edge with an install offer: an Install button that opens the browser's dialog.
    The browser's own mini banner is held back for it.
  - Android without an offer: the browser menu steps.
  - Computers: nothing.
  - "Not now" hides it until Monarchy is next opened. It's never saved: the risk to the data
    doesn't go away.
- **Get statements page**, opened from the empty Accounts card ("How to get statements") and
  from Import. It has numbered steps for Chase, Amex, Wells Fargo and any other bank, with a
  link to each bank's site, opened in Safari as the Console links are. From Accounts it ends
  with Import statements, which takes its place. From Import it doesn't, since Import is
  underneath.
- The empty Accounts card and Import no longer name only Chase and Amex: "from your bank".

## Consequences

- An iPhone friend sees the Home Screen steps before importing anything, so their statements
  start in the app that keeps them.
- The bank steps name each bank's labels as their sites show them today (December 2026). They
  change, so the guide is checked against the sites before each release that touches import.
- AI stays optional and isn't part of first run: it's offered after the first import, as
  before (decision 0008). Since 2026-12-16, at the user's choice, after every import that
  leaves anything AI hasn't tried, until AI is on; it was once only. Transactions asks too, in
  the same card at the top, since the app works best with AI on; "Not now" there lasts until
  the app is reopened.
