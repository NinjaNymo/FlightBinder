# Data model

All content is stored in the folder mapped to `/data`.

```text
library.json                  marks the folder and its format
aircraft/<id>/
  aircraft.json               name of the aircraft
  catalogue.json              commands and axes reported by DCS
  categories.json             editable groups and their members
  actions.json                personal aliases and descriptions
  devices/<id>.json           assignments and changes on one DCS device
  devices/<id>.report.html    newest report, exactly as supplied
  devices/<id>.diff.lua       newest profile, exactly as supplied
.flightbinder/                temporary work, never content
```

## Format 1

`library.json`

```json
{
  "schemaVersion": 1
}
```

`aircraft/<id>/aircraft.json`

```json
{
  "schemaVersion": 1,
  "id": "6f1c2f0e-3c1b-4b57-9f0a-0d6c1f7f2a11",
  "name": "Example Trainer"
}
```

| Field | Rule |
| --- | --- |
| `schemaVersion` | The same number in every file of a library |
| `id` | UUID created by the server, never changed, equal to the folder name |
| `name` | 1 to 80 characters. The app refuses names that differ only in capitals. |

The other files appear with the first import.

| File | Content |
| --- | --- |
| `catalogue.json` | `actions` with the DCS `id`, exact `name`, `kind` and `dcsCategories`. `missing` marks commands absent from the newest reports. `profileOnly` marks commands known only from a Lua profile. |
| `categories.json` | `categories` with `id`, `name`, `color` and the original `dcsName`, and `memberships` by action |
| `actions.json` | Only actions with an `alias` or `description` |
| `devices/<id>.json` | `dcsName`, which identifies the device, a `report` with its assignments, and a `profile` with additions, changes, removals and `unsupported` parts |

An assignment has a `key`, optional `modifiers` and an optional `filter` with the axis settings as DCS wrote them. A missing `filter` means DCS did not specify one. Lists are sorted by DCS identifier.

The bindings shown in the app are combined from these files on every request. Imports never change `actions.json`. They change `categories.json` only to add new commands and accepted new groups.

The schemas are defined in `src/shared/aircraft.ts` and `src/shared/dcs.ts`. JSON is indented by two spaces, keeps a fixed field order and ends with a newline.

Folders under `aircraft` that are not named with a UUID are ignored. A damaged aircraft file is reported in the app and left unchanged.

## Saving

- One file: write a temporary file beside it, flush it, then replace the original.
- Several files: stage them in `.flightbinder/commit`, then write `journal.json`. Before the journal exists nothing has changed. After it exists, the next start finishes the change.
- Removing an aircraft moves its folder into `.flightbinder`, then deletes it permanently. An interrupted deletion finishes at the next start.
- At startup, FlightBinder empties `.flightbinder` and otherwise removes only its own leftover temporary files, named `.<file>.<uuid>.tmp`.
- To save an edit, the browser sends back the version it opened, a hash of the file. If the file has changed since, the save is refused and the newer content returned.

Only one FlightBinder container may use a folder at a time. Edit files by hand only while the container is stopped.

## Upgrades

On startup, a library with an older `schemaVersion` is upgraded one format at a time. All files are changed in memory, checked against the new schemas, then saved as one change. If anything fails, no file changes and the app explains the problem. Content from a newer format is refused without changes.

| Format | Introduced | Change |
| --- | --- | --- |
| 1 | 0.2.0-m1 | First format. 0.3.0-m2 added the DCS files without changing existing ones. |

## Version control

If you keep this folder in your own Git repository, ignore `.flightbinder/` and `.*.tmp`.

## Browser preferences

The last aircraft and sidebar state are stored in the browser, not in this folder.
