# Monarchy

A private personal finance tracker that runs entirely on your device.

- **On-device only.** Transactions are stored in your browser. There is no server and no account.
  A Content Security Policy stops the app from sending data anywhere.
- **Works offline** and installs to the iPhone home screen (Safari → Share → Add to Home Screen).
- **Updates only when you tap "Update".**
- Imports CSV/OFX statement exports. _(in progress)_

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
