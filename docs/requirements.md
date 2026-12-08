# Requirements

Living document. Agreed items are firm; open questions block the features that depend on them.

## Agreed

### Platform

- R1. A web app (PWA), designed for iPhone first, usable on desktop.
- R2. Installable to the home screen and fully usable offline.

### Data and privacy

- R3. All financial data stays on the device. No backend, no accounts, no third-party services.
- R4. The app must not be able to send data off the device (enforced by CSP).
- R5. The app asks the browser for persistent storage. iOS can evict data from sites that
  aren't installed after 7 days without use.
- R6. Encrypted backup export and restore, so data survives eviction or a lost phone.

### Import

- R7. Import statements as CSV and OFX/QFX files via the file picker. On iPhone this reaches
  iCloud Drive, Google Drive and Dropbox through the Files app.
- R8. Imports roughly monthly. Data persists between sessions; nothing is re-imported on launch.
- R9. Re-importing a file, or overlapping files, must not create duplicates. Selecting
  "all files in the folder" must be safe. Uncertain matches are shown for review, never silently dropped.

### Updates and security

- R10. New versions activate only when the user taps "Update", and the banner says what changed.
- R11. Hosted as a static site on GitHub Pages from a public repo (the code is public; the data never is).

## Open questions

- Q1. Which accounts? (checking, savings, credit cards, investments, loans)
- Q2. Which banks/cards, and what export formats does each offer? Need one scrambled sample of each.
- Q3. Currency, or currencies?
- Q4. Categories: your own list or a starter set? Rule-based auto-categorization (e.g. payee contains "UBER" → Transport)?
- Q5. First views: monthly spending by category, cash flow, net worth, budgets?
- Q6. Needed in the first version: split transactions? Detecting transfers between your own accounts?
- Q7. Frustrations with other finance apps to avoid?
