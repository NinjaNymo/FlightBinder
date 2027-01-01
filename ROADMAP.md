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
- **0.5.0-m4.5:** detailed views for panels inside panels, and cockpit items without types.
- **0.5.0-m4.6:** annotations that can be moved, and pictures of mentions in the text.
- **0.5.0-m4.6.1:** a correction for annotations on automatic pictures.
- **0.5.0-m4.6.2 (in testing):** pictures of mentions while editing, without titles and captions.

After 1.0: a 3D hardware view and a more advanced interactive cockpit, in either order.

## Pilot checks for 0.5.0-m4.6.2

If you update from 0.5.0-m4.5 or older, stop the container and copy your content folder first, because going back needs that copy. From 0.5.0-m4.6 or 0.5.0-m4.6.1, no copy is needed. Then update. Use a window of 1920 × 1080.

1. Your procedures, cockpit items, panels and annotated pictures are all still there. Existing annotations have the same colours and places, and no mention shows a picture by itself.
2. Annotate a picture that already has a text, an arrow, a rectangle and a circle. **Move** is selected. Drag each one: it keeps its size, stays inside the picture, and nothing new is drawn. Save and open it again.
3. Choose an annotation in the list and press the arrow keys. It moves in small steps, and further with Shift.
4. Draw a new arrow: it is red. The outline of a cockpit region is still yellow.
5. In a step, select a mention of a knob inside a panel. Turn on **Show picture**, annotate it for this mention, and move the annotation. Save and learn the procedure: the picture is below the sentence, with the annotation in the right place.
6. Do the same for a second mention in the same step, one in **Details**, and one in an action's description. Choose another state or picture for one of them: the picture in the text follows.
7. Select a mention that has annotations. Its details open as before, with a small note at the bottom.
8. The details have no **Delete entry**. It is in the window for editing the entry, away from **Cancel** and **Save entry**, and asks before deleting. Afterwards, a mention with **Show picture** says that the item is no longer available.
9. Use an item with one close-up and two named states without pictures. Mention it in an action's description, turn on **Show picture** and annotate it. Choose the other state, so that **Picture** becomes **Automatic**. **Edit annotations** is still there. Save and reload: the annotation is shown without a warning.
10. Edit a step and turn on **Show picture** for a mention. The picture appears below the line at once, without a title or caption. Change the state, the picture and the annotations, and add a second mention: the pictures follow before you save. Undo also works.
11. Do the same in **Details**, in a list, and in an action's description. Write above and below a picture, and move past it with the arrow keys. Select a picture to enlarge it, close it, and continue writing where you were.

To go back to 0.5.0-m4.6.1, set the version to `v0.5.0-m4.6.1`. To go back to 0.5.0-m4.5, stop the container, restore your copy of the content folder, and set the version to `v0.5.0-m4.5`.

## Open

- Editing from a second computer passes the automated tests. A pilot test on real hardware follows by M5.
- The Hardware view's procedure filter arrives with the split screen (M5).
- Custom DCS modifiers are shown by name. Marking where they are on the hardware follows with M7.
- Licence for the public repository.
- The stable release workflow, which publishes `latest`, is built and rehearsed in M9.
- M7 needs an example of a custom DCS modifier.
