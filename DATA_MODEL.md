# Data model

All content is stored in the folder mapped to `/data`.

```text
library.json                  marks the folder and its format
aircraft/<id>/
  aircraft.json               name of the aircraft
  catalogue.json              commands and axes reported by DCS
  categories.json             editable groups and their members
  actions.json                personal aliases and descriptions
  procedures/<id>.json        one procedure
  cockpit/<id>.json           one switch, instrument or light
  action-images.json          cockpit pictures of DCS actions
  images/<id>.png             pictures, exactly as supplied (.png, .jpg or .webp)
  devices/<id>.json           assignments and changes on one DCS device
  devices/<id>.report.html    newest report, exactly as supplied
  devices/<id>.diff.lua       newest profile, exactly as supplied
hardware/<id>/
  device.json                 one physical device, shared by all aircraft
  images/<id>.png             pictures, exactly as supplied (.png, .jpg or .webp)
sources.json                  manuals and other sources, shared by all aircraft
.flightbinder/                temporary work, never content
```

## Format 2

`library.json`

```json
{
  "schemaVersion": 2
}
```

`aircraft/<id>/aircraft.json`

```json
{
  "schemaVersion": 2,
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

### Procedures and cockpit reference

| Part | Content |
| --- | --- |
| Procedure | `name` and `sections`, each with a `name` (may be empty) and ordered `steps` |
| Step | `type`, `learningOnly`, a short `instruction`, an `explanation` of paragraphs and lists, personal `notes`, `images` and `citations` |
| Text | A list of parts. Each is `text`, optionally `bold` or `italic`, or a `reference`. |
| Reference | `kind` (`action` or `cockpit`), `id`, the last known `label`, and an optional expected `state` and `image` |
| Image | `file`, size, `caption`, optional `state`, a `credit` or `personal`, and `annotations` as fractions of the picture |
| Citation | A `source` and an optional `place`, such as a page or time |
| Cockpit entry | `name`, `kind`, `location`, `description`, `images`, `citations` and related `actions` |

Steps never contain bindings. If a referenced item is deleted, the step keeps its label and marks it. A source cannot be deleted while it is cited. Pictures are deleted after the content is saved without them.

### Hardware

`hardware/<id>/device.json` holds one device:

| Field | Content |
| --- | --- |
| `name`, `dcsDevice` | Your name, and the exact DCS device it belongs to. A macropad uses `Keyboard`. |
| `controls` | Physical controls with a name and `inputs`. Each input has a `name`, such as "Up", and the `combo` DCS receives. No `combo` means it sends nothing or is not known. |
| `views` | Pictures or blank canvases, with their size in pixels and `markers`. A marker places a `control`, or one `input` of it, using fractions of the view. A control can have markers in several views. A marker's optional `label` holds the chosen `side` and `order` from the top. Without it, the app places the label. |

A layout contains no actions. Bindings are matched by DCS device and input for the selected aircraft, so moving or renaming a control cannot change a binding. Replaced pictures are deleted after the new layout is saved.

The schemas are defined in `src/shared/aircraft.ts`, `src/shared/hardware.ts`, `src/shared/procedures.ts` and `src/shared/dcs.ts`. JSON is indented by two spaces, keeps a fixed field order and ends with a newline.

Folders under `aircraft` and `hardware` that are not named with a UUID are ignored. A damaged file is reported in the app and left unchanged.

## Saving

- One file: write a temporary file beside it, flush it, then replace the original.
- Several files: stage them in `.flightbinder/commit`, then write `journal.json`. Before the journal exists nothing has changed. After it exists, the next start finishes the change.
- Removing an aircraft or device moves its folder into `.flightbinder`, then deletes it permanently. An interrupted deletion finishes at the next start.
- At startup, FlightBinder empties `.flightbinder` and otherwise removes only its own leftover temporary files, named `.<file>.<uuid>.tmp`.
- To save an edit, the browser sends back the version it opened, a hash of the file. If the file has changed since, the save is refused and the newer content returned.

Only one FlightBinder container may use a folder at a time. Edit files by hand only while the container is stopped.

## Upgrades

On startup, a library with an older `schemaVersion` is upgraded one format at a time. All files are changed in memory, checked against the new schemas, then saved as one change. If anything fails, no file changes and the app explains the problem. Content from a newer format is refused without changes.

| Format | Introduced | Change |
| --- | --- | --- |
| 1 | 0.2.0-m1 | First format. 0.3.0-m2 added the DCS files and 0.4.0-m3.1 the hardware files, without changing existing ones. |
| 2 | 0.4.0-m3.2 | Hardware markers can hold a label position. Existing content only gets the new version number. 0.5.0-m4 added procedures, cockpit entries, pictures and sources without changing existing files. |

## Version control

If you keep this folder in your own Git repository, ignore `.flightbinder/` and `.*.tmp`.

## Browser preferences

The last aircraft, sidebar state, hidden devices, chosen views, label choices and the last procedure and step are stored in the browser, not in this folder.
