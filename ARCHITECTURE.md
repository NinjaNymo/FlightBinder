# Architecture

FlightBinder is a modular monolith: one server, one web app and one Docker image. The server alone reads and writes the content folder.

## Modules

| Location | Responsibility |
| --- | --- |
| `src/server/main.ts` | Startup and shutdown |
| `src/server/config.ts` | Environment settings |
| `src/server/storage-check.ts` | Startup check of the content folder |
| `src/server/request-guard.ts` | Approved addresses and same-origin writes |
| `src/server/app.ts` | HTTP routes, security headers and web files |
| `src/shared` | Zod schemas used by server and browser |
| `src/web` | React interface |
| `tests` | Unit and browser tests with generated data |
| `scripts` | Check commands |

Later milestones add storage and migrations (M1), DCS file handling (M2), hardware (M3) and procedures (M4) as separate modules. The procedure format will have one definition in `src/shared`.

## Startup

1. Read and validate the settings. Invalid settings stop the server with an explanation.
2. Check that the content folder supports create, write, flush, rename, read and remove, using a uniquely named temporary file.
3. Serve the app. If the check failed, the page and log explain why and the container reports itself unhealthy. Later milestones must refuse every save in this state.

## Requests

Every request must use an address from `FLIGHTBINDER_ALLOWED_HOSTS`, `localhost` or `127.0.0.1`. Writes also need an `Origin` equal to that address over HTTP and the header `X-FlightBinder-Request: 1`. No cross-origin access is granted.

## Decisions

| Decision | Reason and trade-off |
| --- | --- |
| Node runs the server's TypeScript directly | No server build step. Only TypeScript syntax that can be erased is allowed. |
| Fixed non-root user, `99:100` by default | Matches Unraid's standard identity, and the container never runs as root. A different user needs Docker's `--user` option. |
| The image does not create `/data` | A forgotten mapping is reported instead of hiding content inside the container. |
| A storage failure leaves the page available | The pilot sees the reason in the browser as well as the log. |
| Request guard exists before any write route | Installation settings stay the same when editing arrives in M1. |
| System fonts | Offline and small. Appearance differs slightly between operating systems. |
| Schemas import Zod from `src/shared/zod.ts`, which turns off generated code | Allows a content security policy without `unsafe-eval`. |
| shadcn/ui is added with the first interactive components | M0 has none. |
| Images are built for `amd64` only | This is the Unraid platform. ARM hosts are not supported yet. |
