# Roadmap

| Milestone | Outcome | Status |
| --- | --- | --- |
| M0 · Deployment | Install the empty app and verify network and storage | Done |
| M1 · Workspace | Add aircraft, main workspaces and safe storage | Done |
| M2 · Read DCS exports | Import reports and profiles and inspect bindings | Done |
| M3 · Map physical controls | Editable 2D hardware layouts and lookups | Done |
| M4 · Write and read a procedure | Procedure editor, references, learning mode and a basic virtual cockpit | In testing |
| M5 · Practise beside DCS | Split-screen learning and in-flight checklist | Next |
| M6 · Organize and reuse | Linked procedures, search and categories | Planned |
| M7 · Edit and export bindings | Binding editor and DCS profile downloads | Planned |
| M8 · Exchange procedures | Share procedures and import external drafts | Planned |
| M9 · Release verification | Stable 1.0 release and upgrade tests | Planned |

The basic virtual cockpit was moved ahead of M5. It was built in two parts, which are published together as **0.5.0-m4.4**. Later milestones are published separately.

- **0.5.0-m4.3 (accepted as a local preview, not published):** cockpit pictures with marked regions, named states, automatic close-ups, and named states in procedure steps.
- **0.5.0-m4.4 (in testing):** annotations that belong to one mention, and `@` mentions in action descriptions.

After 1.0: a 3D hardware view and a more advanced interactive cockpit, in either order.

## Pilot checks for 0.5.0-m4.4

Update directly from 0.5.0-m4.2. Stop the container and copy your content folder first, because going back needs that copy. Use a window of 1920 × 1080.

1. Your aircraft, cockpit entries, pictures and procedures are all still there. Open an action that already has a description. The text and its line breaks are unchanged.
2. Select the pencil. In the description, type `@` and choose a switch. Give it a state, then save. Open the editor again: everything is as you left it.
3. Select the switch in the description. Its details open, and **Back to …** returns to the action.
4. In a procedure, mention that action. Learn the procedure, go to a later step, open the action and then its switch, and go back. You are still at the same step.
5. In one step, mention the HUD twice with the same picture. Use **Annotate for this mention** on each, and point at different things. Save and learn the procedure: each mention shows only its own marks, also when enlarged.
6. Open the HUD in **Cockpit Reference**. Its picture shows none of those marks.
7. Edit the step and choose another picture for the first mention. A warning appears, and the marks are not on the new picture. Select **Use the marked picture**: they are back.
8. Annotate a close-up from the virtual cockpit, save, then replace that view's screenshot. The step warns you and shows no marks on the new screenshot.
9. Change some marks, then select **Cancel** and discard. The saved marks are unchanged.

## Open

- Editing from a second computer passes the automated tests. A pilot test on real hardware follows by M5.
- The Hardware view's procedure filter arrives with the split screen (M5).
- Custom DCS modifiers are shown by name. Marking where they are on the hardware follows with M7.
- Licence for the public repository.
- The stable release workflow, which publishes `latest`, is built and rehearsed in M9.
- M7 needs an example of a custom DCS modifier.
