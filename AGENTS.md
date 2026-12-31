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

### Publishing a milestone

Every major and minor milestone, such as `0.5.0-m5` and `0.5.0-m5.1`, is published separately with this procedure. These instructions grant nobody permission to publish. Only the authorized release operator does steps 2 to 6. In Claude Dev Loop, the host runs Git and the tests, and Claude only edits files.

1. **Prepare.** Set the version in `package.json` and `package-lock.json`, update the documents, and pass the local checks and review. Hand over the exact list of reviewed public files, the test results, and the upgrade and rollback notes.
2. **Commit.** Stage those files by name. Inspect `git diff --cached` and check it for private material. Commit on `master` and push normally, never with force.
3. **Wait for Checks.** Both the `application` and `container` jobs must pass for that exact commit.
4. **Tag.** Create an annotated tag on that commit that matches the version, such as `v0.5.0-m5`, and push only that tag.
5. **Verify.** Follow the **Milestone image** workflow until it passes. Confirm that GHCR has the version and that `dev` points to the same image.
6. **Report.** Give the pilot the exact image name and the rollback note. The pilot updates Unraid.

Never change `latest`, and never move or replace a published tag or version. A correction needs a new version, such as `0.5.0-m5.2`.

Do not wait idly for GitHub. Once the milestone is committed, independent review, QA or other authorized work can continue. Keep later changes out of the milestone's commit and tag.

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
