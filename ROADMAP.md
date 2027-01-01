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
- **0.5.0-m4.4:** annotations that belong to one mention, and `@` mentions in action descriptions.
- **0.5.0-m4.5 (in testing):** detailed views for panels inside panels, and cockpit items without types.

After 1.0: a 3D hardware view and a more advanced interactive cockpit, in either order.

## Pilot checks for 0.5.0-m4.5

Stop the container and copy your content folder first, because going back needs that copy. Then update. Use a window of 1920 × 1080.

1. Your aircraft, cockpit items, states, annotated pictures and procedures are all still there, and every cockpit view is still at the top. The reference list is alphabetical and shows no types.
2. Mark a radio in **Edit cockpit** and type a new name. There is one **Create** choice. Select **Add detailed view**, mark two knobs on it, and save.
3. Click the radio once: its details open. Double-click it: the two knobs can be seen, and the path shows where you are. Use the path to go back. The radio is highlighted.
4. Edit another item and open **Detailed view**. Try a picture of one of its states, then **Unlink** it and save. The view is now at the top level, and the state still has its picture.
5. Replace the screenshot that the radio was marked on. The radio's detailed view still shows the original picture, with the knobs in the right place.
6. Mark the radio in a second view too. Inside the radio, **Also in** offers the other view.
7. Mention one knob in a procedure and annotate its close-up for that mention. Save, and learn the procedure: the marks are in the right place.
8. Go to a later step, open the knob and select **Show in cockpit**. Explore, edit the panel, save and close the window. You are still at the same step.
9. Delete an item that has a detailed view. The view and its regions are now at the top level.

To go back, stop the container, restore your copy of the content folder, and set the version to `v0.5.0-m4.4`.

## Open

- Editing from a second computer passes the automated tests. A pilot test on real hardware follows by M5.
- The Hardware view's procedure filter arrives with the split screen (M5).
- Custom DCS modifiers are shown by name. Marking where they are on the hardware follows with M7.
- Licence for the public repository.
- The stable release workflow, which publishes `latest`, is built and rehearsed in M9.
- M7 needs an example of a custom DCS modifier.
