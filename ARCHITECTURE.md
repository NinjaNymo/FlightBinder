# Architecture

FlightBinder is a modular monolith: one server, one web app and one Docker image. The server alone reads and writes the content folder.

## Modules

| Location | Responsibility |
| --- | --- |
| `src/server/main.ts` | Startup and shutdown |
| `src/server/config.ts` | Environment settings |
| `src/server/storage/check.ts` | Startup check of the content folder |
| `src/server/storage/files.ts` | Interruption-safe file writes and recovery |
| `src/server/storage/library.ts` | Opening, format versions, upgrades and one-at-a-time changes |
| `src/dcs` | Reading and comparing DCS files. Pure functions without storage or network access. |
| `src/hardware` | Matching bindings to physical controls, label visibility and label placement. Pure functions. |
| `src/procedures` | Changes to a procedure and lookup of its references. Pure functions. |
| `src/cockpit` | Drawing regions on cockpit views, finding the way through panels, choosing the picture or close-up to show, matching a mention's marks to it, and finding and moving annotations. Pure functions. The server uses `panels.ts`, `pictures.ts` and `regions.ts`, which are copied into the image by name. |
| `src/server/content.ts` | Procedures, cockpit entries, cockpit views, and saving everything the pilot adds to an action as one change |
| `src/server/images.ts` | Checking, serving and removing pictures |
| `src/server/hardware.ts` | Device layouts and pictures |
| `src/server/categories.ts` | Category editing |
| `src/server/dcs-import.ts` | Import preview and acceptance |
| `src/server/bindings.ts` | Resolves current bindings, aliases and descriptions |
| `src/server/dcs-store.ts` | Reads the stored DCS data |
| `src/server/aircraft.ts` | Aircraft records and stale-edit detection |
| `src/server/request-guard.ts` | Approved addresses and same-origin writes |
| `src/server/app.ts` | HTTP routes, security headers and web files |
| `src/shared` | Zod schemas used by server and browser |
| `src/web` | React interface; `components/ui` holds shadcn/ui-style components |
| `tests` | Unit and browser tests with generated data |
| `scripts` | Check commands |

`src/shared/procedures.ts` is the one definition of the procedure and cockpit entry formats, and `src/shared/cockpit-views.ts` of the virtual cockpit. Both procedures and action descriptions use the text and mentions in `src/shared/text.ts`.

## Startup

1. Read and validate the settings. Invalid settings stop the server with an explanation.
2. Check that the content folder supports create, write, flush, rename, read and remove, using a uniquely named temporary file.
3. Finish or discard an interrupted change, then create, check or upgrade the library.
4. Serve the app. If a storage step failed, the page and log explain why, the container reports itself unhealthy, and content requests are refused.

## Requests

Every request must use an address from `FLIGHTBINDER_ALLOWED_HOSTS`, `localhost` or `127.0.0.1`. Writes also need an `Origin` equal to that address over HTTP and the header `X-FlightBinder-Request: 1`. No cross-origin access is granted.

## Import

A preview analyses the chosen files and stores nothing. Accepting sends the same files again with the chosen pairings. The server repeats the whole analysis, refuses mismatches, and refuses if the stored content changed since the preview. All files are then saved as one change. If that change is interrupted, content stays unavailable until a restart completes it.

## Hardware

A layout is edited as a draft in the browser and saved as a whole, with any new pictures. New parts carry temporary identifiers, which the server replaces with permanent ones.

Layouts know devices and inputs, not actions. `src/hardware/resolve.ts` matches them with the selected aircraft's bindings. An input that sends a whole combination, like a macropad key, matches that combination. Otherwise its main key matches, and the modifiers are shown as "Hold".

Labels are split at the middle of the marked controls, balanced a little, and ordered so that their lines do not cross. This uses every marked control, so hiding labels never moves one to the other side. A position the pilot chooses always wins.

## Procedures

The stored text is a small format of its own, not the editor's. `src/web/lib/rich-text.ts` converts between the two, so the editor can be replaced without touching content. Mentions store an identifier and are looked up each time they are shown.

The server returns everything written for an aircraft in one response. After any save, open views load the newest content.

## Cockpit

All cockpit views are edited as one draft and saved together. Entries are separate files, so one created from a region or a procedure is saved at once, independently of that draft.

The picture shown first is the one chosen for the step, then the state's, then the entry's, then a close-up. A named state skips entry pictures that belong to or are tagged with another state, and may end up without a picture. `src/cockpit/pictures.ts` holds this order. A mention stores the identifier of a named state together with its last known text, so it stays readable if the state is removed.

A view either is at the top level or is the detailed view of one entry. An entry can be marked in several views, so a detailed view can have several parents. `src/cockpit/panels.ts` finds the way to a view, and the address holds the way the pilot took. The editor does not offer entries that would make a panel contain itself, and the server checks the whole graph before saving. If an entry is deleted, its detailed view is read as a top level view again.

A detailed view is created, linked or removed in the same save as its entry, so both files change or neither does. That save names the version of the cockpit views the pilot saw when choosing, and is refused if any view has changed since. The editor then clears the choice instead of repeating it. Saving an entry without such a choice does not depend on the views. Pictures can be shared by entries and views. Before deleting one, the server looks through all content of the aircraft, and keeps it if anything cannot be read.

A mention can ask to show its picture with the text. `MentionPictures.tsx` places it below the paragraph or list item that holds the mention, and uses the same choice of picture as the details. While editing, `src/web/lib/mention-places.ts` keeps an element below each of those lines, and the same component fills it. These elements are editor decorations, so they are never part of the text that is saved, copied or undone. The code calls the annotations of a mention its marks.

A mention can hold marks of its own, together with the picture they were drawn on. Drawing them also makes that picture the mention's chosen one. `src/cockpit/marks.ts` decides whether marks may be shown: only on exactly that picture, whether it is chosen or automatic, and for a close-up only while its view still shows the same part of the same file. Otherwise the reader and editor say why they are missing.

A cockpit item opened from an action's description replaces the action inside its panel. The address does not change, so the page behind it, such as a procedure, keeps its position.

## Views and tabs

While an editor has unsaved changes, leaving it needs confirmation.

The address holds the section and aircraft, so each tab keeps its own view through a reload. An address without a view is a fresh launch: it opens Procedures for the last aircraft used in that browser. An unknown aircraft is reported, never replaced by another.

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
| shadcn/ui components are written into the project, using Radix | Only the parts in use are included. |
| The security policy allows inline styles | Radix menus and dialogs need them. Scripts and all external content stay blocked. |
| Record versions are hashes of the saved file | Files stay free of counters, and edits made outside the app are detected too. |
| The library is read from disk for each request | The files remain the only source of truth. An index can be added if size requires it. |
| Several files change through a journal | Either all or none of the change survives an interruption, without copying large media. |
| DCS reports are read with a strict pattern, not an HTML parser | DCS does not escape names, so an HTML parser could alter them. A changed format is refused instead of misread. |
| Lua profiles are read by a small data parser | No Lua code can run and no Lua dependency is needed. |
| Uploads are sent as base64 JSON | No extra dependency, and files stay byte for byte. Suitable for these file sizes. |
| Procedures are edited with Tiptap | Mentions behave as single units in the text, and typing, undo and pasting are reliable. It roughly doubles the size of the web app, which is loaded only from the local server. |
| Close-ups are drawn from the view's picture, never stored | They follow every change to a region and need no extra files. The browser loads the whole picture to show a part of it. |
| A detailed view from a region is a fixed crop of the original file | No picture is copied, and the view never changes by itself. If the first view gets a new screenshot, the old file stays as long as the crop uses it. |
| The link to a detailed view is stored with the view, not the entry | All links are in one file, so cycles can be checked and refused in one place. |
| Pictures of mentions stand below the sentence, not inside it | The sentence stays readable, also with several pictures. |
| Marks for one mention are stored in the mention | They are saved, cancelled and deleted with its text, and the shared picture is never touched. The same marks in two places must be drawn twice. |
| Marks on a close-up are positions on the whole view picture | They stay on the same spot when a region is moved or resized, but may then lie outside the close-up, which is reported. |
| Regions, states and pictures can be removed while a step uses them | Nothing blocks editing the cockpit. Steps mark what is no longer available instead. |
| There is no source library | A picture's caption can hold a credit. A separate library made the step editor harder to use. |
| Typing `@` opens a list with its own search field | Names with spaces work, and items can be created from it without disturbing the sentence. |
| Pictures are recognised by their content, and SVG is refused | An SVG can contain scripts. Pictures are stored unchanged and served with a fixed type. |
| The security policy allows `blob:` images | Needed to show a chosen picture before it is saved. |
| Images are built for `amd64` only | This is the Unraid platform. ARM hosts are not supported yet. |
