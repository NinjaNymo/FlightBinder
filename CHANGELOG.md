# Changelog

## 0.2.0-m1.1 (test version)

- Remove an aircraft and everything stored with it, after a clear warning.

## 0.2.0-m1 (test version)

- Add, rename and switch between aircraft.
- Procedures, Actions & Bindings, Hardware and Cockpit Reference workspaces, still empty.
- Settings page with the version and content folder.
- Each browser remembers its own aircraft and page.
- Interrupted saves keep a complete file, and changes made in two browsers no longer overwrite each other unnoticed.

Upgrade: change the image version. FlightBinder creates `library.json` in the content folder. Do not go back to 0.1.0-m0 except for testing; it ignores the content.

## 0.1.0-m0 (test version)

- First installable version: an empty FlightBinder page showing the version and storage status.
- Checks access to the content folder at startup and explains problems.
- Accepts only the addresses you configure.

No content is saved yet, so there are no upgrade steps.
