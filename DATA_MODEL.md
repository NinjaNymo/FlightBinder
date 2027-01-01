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
  cockpit-views.json          pictures and regions of the virtual cockpit
  action-images.json          cockpit pictures of DCS actions
  images/<id>.png             pictures, exactly as supplied (.png, .jpg or .webp)
  devices/<id>.json           assignments and changes on one DCS device
  devices/<id>.report.html    newest report, exactly as supplied
  devices/<id>.diff.lua       newest profile, exactly as supplied
hardware/<id>/
  device.json                 one physical device, shared by all aircraft
  images/<id>.png             pictures, exactly as supplied (.png, .jpg or .webp)
.flightbinder/                temporary work, never content
```

## Format 7

`library.json`

```json
{
  "schemaVersion": 7
}
```

`aircraft/<id>/aircraft.json`

```json
{
  "schemaVersion": 7,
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
| `actions.json` | Only actions with an `alias` or `description`. The description is a list of paragraphs and lists, in the same format as a step's `details`, with at most 5,000 typed characters. |
| `devices/<id>.json` | `dcsName`, which identifies the device, a `report` with its assignments, and a `profile` with additions, changes, removals and `unsupported` parts |

An assignment has a `key`, optional `modifiers` and an optional `filter` with the axis settings as DCS wrote them. A missing `filter` means DCS did not specify one. Lists are sorted by DCS identifier.

The bindings shown in the app are combined from these files on every request. Imports never change `actions.json`. They change `categories.json` only to add new commands and accepted new groups.

### Procedures and cockpit reference

| Part | Content |
| --- | --- |
| Procedure | `name` and `sections`, each with a `name` (may be empty) and ordered `steps` |
| Step | `type`, `learningOnly`, a short `instruction`, `details` as paragraphs and lists, and `images` |
| Text | A list of parts. Each is `text`, optionally `bold` or `italic`, or a `reference`. |
| Reference | `kind` (`action` or `cockpit`), `id`, the last known `label`, and an optional expected `state` as free text, `stateId` of a named state, `image` or `region` to show, and `marks`. With `showPicture: true`, a `cockpit` reference shows its picture with the text. |
| Marks | Drawings for one mention only: 1 to 100 `annotations`, and the `target` they were drawn on. The target is an `image`, or a `region` with the `file` and any `crop` of its view. For a region, positions are fractions of the whole view. |
| Image | `file`, size, `caption`, optional `state`, and `annotations` as fractions of the picture |
| Cockpit entry | `name`, `location`, `description`, `images`, related `actions`, `states` and an optional default `picture`. Older entries keep a `kind`, which is no longer used. |
| State | `name`, `description`, `images` and an optional default `picture` |
| Default picture | Either `image`, one of the entry's own pictures, or `region`, a close-up drawn from a cockpit view |
| Cockpit view | `name`, `image` file, an optional `crop`, the size of what is shown, and `regions`. The order in the file is the order shown. With an `entry`, it is the detailed view of that entry. Without one, it is at the top level. |
| Crop | The part of the file that a view shows, as fractions of the file |
| Region | `shape`, position and size as fractions of the picture, and the `entry` it shows |

A close-up is drawn from the view's picture and never stored as a second file. The same picture used for several views is stored once. If an entry is deleted, its regions stay without a valid link and can be linked again. A link to a removed region or state is treated as no longer available.

An entry has at most one detailed view, and a view never leads back to itself. Files that break these rules are refused when saving. A view whose `entry` was deleted counts as a top level view.

An entry and several views can use the same file. It is deleted only when no content of the aircraft uses it. The file named in marks does not count as a use.

Marks are shown only on their target. If it is removed, or a view gets another file, the marks stay in the mention but are not shown until the pilot clears them.

Steps never contain bindings. If a referenced item is deleted, the step keeps its label and marks it. Pictures are deleted after the content is saved, once nothing uses them.

### Hardware

`hardware/<id>/device.json` holds one device:

| Field | Content |
| --- | --- |
| `name`, `dcsDevice` | Your name, and the exact DCS device it belongs to. A macropad uses `Keyboard`. |
| `controls` | Physical controls with a name and `inputs`. Each input has a `name`, such as "Up", and the `combo` DCS receives. No `combo` means it sends nothing or is not known. |
| `views` | Pictures or blank canvases, with their size in pixels and `markers`. A marker places a `control`, or one `input` of it, using fractions of the view. A control can have markers in several views. A marker's optional `label` holds the chosen `side` and `order` from the top. Without it, the app places the label. |

A layout contains no actions. Bindings are matched by DCS device and input for the selected aircraft, so moving or renaming a control cannot change a binding. Replaced pictures are deleted after the new layout is saved.

The schemas are defined in `src/shared/aircraft.ts`, `src/shared/cockpit-views.ts`, `src/shared/hardware.ts`, `src/shared/procedures.ts`, `src/shared/text.ts` and `src/shared/dcs.ts`. JSON is indented by two spaces, keeps a fixed field order and ends with a newline.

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

There is no downgrade. To go back to a version with an older format, restore a copy of the folder made before the upgrade.

| Format | Introduced | Change |
| --- | --- | --- |
| 1 | 0.2.0-m1 | First format. 0.3.0-m2 added the DCS files and 0.4.0-m3.1 the hardware files, without changing existing ones. |
| 2 | 0.4.0-m3.2 | Hardware markers can hold a label position. Existing content only gets the new version number. 0.5.0-m4 added procedures, cockpit entries, pictures and sources without changing existing files. |
| 3 | 0.5.0-m4.1 | A step's `explanation` is now `details`. Personal notes, sources and credits are removed. |
| 4 | 0.5.0-m4.3, a local preview that was not published | Adds `cockpit-views.json`, and `states` and a default `picture` to cockpit entries. Existing entries get an empty list of states. Nothing else changes. |
| 5 | 0.5.0-m4.4 | Content from 0.5.0-m4.2 passes through formats 4 and 5 in the same start. An action's `description` is now text with mentions. Each line of an existing description becomes a paragraph. Mentions can hold `marks`, which existing ones do not have. |
| 6 | 0.5.0-m4.5 | Cockpit views can have an `entry` and a `crop`, and `kind` is optional in cockpit entries. Existing content only gets the new version number, so all views stay at the top level. |
| 7 | 0.5.0-m4.6 | Mentions can have `showPicture`, which existing ones do not have. Existing content only gets the new version number. |

## Version control

If you keep this folder in your own Git repository, ignore `.flightbinder/` and `.*.tmp`.

## Browser preferences

The last aircraft, sidebar state, hidden devices, chosen views, label choices, whether all cockpit regions are shown, and the last procedure and step are stored in the browser, not in this folder.
