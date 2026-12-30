# DCS integration

FlightBinder only reads copies of files the pilot supplies. It has no access to DCS or its folders. Writing profiles follows in M7.

## Supported files

### "Make HTML" report

One file per device. The heading names the device. Each row has Combos, Command, Category and Hash.

| Part | How it is read |
| --- | --- |
| Heading | The exact text identifies the device, including the identifier in braces |
| Hash | Opaque identifier, used to match rows and profile entries |
| Command | Exact text. DCS does not escape `&`, and some names end with a space. |
| Category | `;` separates several categories. A blank axis category becomes "Axes". |
| Combos | `; ` separates alternatives. ` - ` joins modifiers and key. |

`RShift - -` is the minus key with a modifier, and `LAlt - ;` is the semicolon key.

A report is refused if any row cannot be read. The style sheet link is ignored, and the file is never displayed as a web page.

### `.diff.lua` profile

The profile lists only differences from the DCS defaults: `added`, `changed` and `removed` under `axisDiffs` and `keyDiffs`. `reformers` are modifiers and `filter` holds axis settings.

The file is read as data and never executed. Only literal tables, text, numbers, `true` and `false` are accepted. Unknown fields are listed for the pilot and kept in the stored original. An unreadable modifier makes the file unusable, because dropping it would change the combination.

## Combining them

| Supplied | Result |
| --- | --- |
| Report | Complete bindings for that device, without axis settings |
| Profile | Only recorded changes. The device is marked incomplete. |
| Both | Complete bindings with axis settings |

A profile does not name its device. FlightBinder compares it with every report: each added or changed input must be present, each removed input absent, and identifiers and names equal. It suggests a device only if exactly one agrees, and the pilot confirms. A mismatched pairing is refused. A binding found only in the report is a normal, unchanged default.

If a later report contradicts the stored profile, the report is used and the profile is marked out of date.

## Assumptions and limits

- Identifiers starting with `a` and a digit are axes. Everything else is a command.
- Identifiers may change after a DCS update. Commands that disappear are kept and marked. It is not verified that identifiers stay the same between versions or languages.
- Modifiers other than the standard keyboard ones are shown as custom modifiers of an unknown device. No real example has been tested.
- Files must be UTF-8 text.
- Reports omit axis settings. A missing setting is shown as not specified, never as a default value.

## Verification

The public tests in `tests/unit/dcs.test.ts` and `tests/unit/dcs-import.test.ts` use generated files. The import has also been checked privately against a real export of one aircraft with seven devices and three profiles. No exported profile has been loaded back into DCS yet; that belongs to M7.
