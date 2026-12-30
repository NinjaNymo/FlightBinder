# Maintainer instructions

These instructions apply to everyone changing FlightBinder, with or without an AI tool.

## Boundaries

- **Private material never enters this repository.** That includes product handoff documents, DCS exports, hardware photos, real bindings, personal procedures, and values copied from them. Tests use generated examples only.
- Ignored files in this folder may be a maintainer's private originals. Never run `git clean` with `-x` or `-X`.
- Stage files by name and review `git diff --cached` before committing.
- Runtime content belongs only in the configured data folder. Never fall back to another location.
- The app works offline: no external fonts, scripts, telemetry, update checks or hosted services.
- Never drop or guess DCS data silently. Refuse a file that cannot be read completely, and list anything kept but not understood.
- The app never reads or writes DCS folders. Pilots supply and download files themselves.
- No accounts, built-in backups, Git synchronization or in-app updater.
- Reads never change data. Every write must pass the request guard.
- Change stored content only inside `library.change`, using `writeFileSafely` for one file or `writeFilesTogether` for a set. Editable records carry a version so stale saves are refused.
- A change to a stored format needs a new `SCHEMA_VERSION`, a migration with tests and an update to `DATA_MODEL.md`.
- The browser runs over plain HTTP on a LAN. Do not use features that need a secure context, such as `crypto.randomUUID`. Create persistent identifiers on the server.
- Keep dependencies few and commit `package-lock.json`.

## Commands

Node.js 26 or newer is required.

```sh
npm ci
npx playwright install chromium   # once
npm run check                     # all automated checks
npm run check:container           # builds and tests the image; needs Docker on Linux
npm run build && npm start        # http://localhost:8765, content in ./data
```

Create the `data` folder before the first `npm start`. For a single part, use `npm run typecheck`, `npm test` or `npm run test:e2e`. The browser tests use the last build.

GitHub runs `check` and `check:container` for pull requests and pushes to `master`.

## Milestones

Work on one independently testable milestone at a time, following [ROADMAP.md](ROADMAP.md). For each one, provide a plain-language pilot checklist, and report automated results, manual results and anything unverified separately. Never describe a file comparison as a DCS reload test.

To publish a test image, set the version in `package.json` and `package-lock.json` (for example `0.2.0-m1`), update the documents, merge to `master`, then push the matching tag `v0.2.0-m1`. GitHub tests that revision, publishes it and moves `dev`. Published versions are never replaced, so a correction needs a new version such as `0.2.0-m1.1`. This process never changes `latest`.

## Documentation

Update these with the change they describe.

| File | Covers |
| --- | --- |
| `README.md` | Setup, updates, usage and troubleshooting |
| `ARCHITECTURE.md` | Modules, dependencies and decisions |
| `CHANGELOG.md` | User-visible changes and upgrade notes |
| `ROADMAP.md` | Milestones and open decisions |
| `DATA_MODEL.md` | Stored formats and migrations |
| `DCS_INTEGRATION.md` | DCS file formats, assumptions and limits |
