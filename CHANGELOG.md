# Changelog

## 0.5.0-m4.6.2 (test version)

- **Show picture** now works while you edit. The picture appears below its line as soon as you turn it on, and follows every change of state, picture and annotations before you save.
- Pictures in the text no longer have a title or caption. The sentence above already names the item. Captions stay in the cockpit details, on pictures you attach yourself, and on enlarged pictures.

Upgrade from 0.5.0-m4.6 or 0.5.0-m4.6.1: change the image version. The content format stays at 7, and you can go back the same way.

Upgrade from 0.5.0-m4.5 or older: **stop the container and copy the content folder first.** The first start upgrades the content to format 7, which those versions refuse. Going back to them needs that copy, as described under 0.5.0-m4.6.

## 0.5.0-m4.6.1 (test version)

- Fixed: with **Automatic** as the picture of a mention, FlightBinder could say that its annotations are on another picture while showing them, and did not let you edit them. The warning now appears only if the automatic picture really is another one.

Upgrade from 0.5.0-m4.6: change the image version. The content format stays at 7, and you can go back to 0.5.0-m4.6 the same way.

Upgrade from 0.5.0-m4.5 or older: **stop the container and copy the content folder first.** The first start upgrades the content to format 7, which those versions refuse. Going back to them needs that copy, as described under 0.5.0-m4.6.

## 0.5.0-m4.6 (test version)

- **Move annotations:** in the annotation window, select **Move** and drag an arrow, shape or text. The arrow keys move the selected one in small steps. Its shape and size stay the same.
- New annotations are red. Existing ones keep their colour, and the outline of a cockpit region stays yellow.
- **Show picture:** a cockpit mention can show its picture below the sentence, with its annotations. It works in instructions, details and action descriptions, and is off until you turn it on.
- Drawings are now called annotations everywhere, as in **Edit annotations** and **Clear annotations**.
- **Delete entry** moved from the cockpit details to the window for editing the entry.
- The note that a picture has annotations for one mention only is now at the bottom of the details. Warnings stay at the top.

Upgrade: **copy the content folder first if you may want to go back.** Stop the container, copy the folder, then change the image version. At the first start, the content is upgraded to format 7. Nothing in your content changes except the format number. 0.5.0-m4.5 and older versions refuse the upgraded content.

To go back to 0.5.0-m4.5: stop the container, put your copy back in place of the content folder, set the image version to `v0.5.0-m4.5`, and start it. Anything you changed after the upgrade is not in that copy.

## 0.5.0-m4.5 (test version)

- **Panels inside panels:** any cockpit item can have a detailed view with its own regions, as deep as you need. The items inside are ordinary items that procedures and actions can mention.
- Make a detailed view from the item's region in the cockpit, one of its pictures, an upload or a view you already have. No picture is stored twice.
- **Explore panel** or a double click opens a detailed view. The path above the picture leads back and marks where you came from.
- **Show in cockpit** finds items inside panels and shows which views contain them. From a procedure or an action, exploring and editing a panel keeps your place.
- Cockpit items no longer have a type. The reference list is alphabetical, and creating an item is one choice.
- A picture shared by an entry and a view is deleted only when neither uses it.

Upgrade: **copy the content folder first if you may want to go back.** Stop the container, copy the folder, then change the image version. At the first start, the content is upgraded to format 6. All existing views stay at the top level, and no entry, picture, mark or mention changes. 0.5.0-m4.4 and older versions refuse the upgraded content.

To go back to 0.5.0-m4.4: stop the container, put your copy back in place of the content folder, set the image version to `v0.5.0-m4.4`, and start it. Anything you changed after the upgrade is not in that copy.

## 0.5.0-m4.4 (test version)

This version includes everything planned as 0.5.0-m4.3, which was only a local preview and is not published. Update directly from 0.5.0-m4.2.

**Virtual cockpit and named states**

- **Virtual cockpit:** add screenshots of the cockpit, mark switches, instruments and lights on them, and select one to see its details. The **Reference list** is still there.
- Cockpit entries can have named states, such as ON and OFF, each with its own description and pictures. States and pictures are optional.
- Every marked region gives its entry a close-up automatically. **Show in cockpit** shows where the item is.
- One pencil button opens the entry editor, with tabs for General, Pictures, States and Related actions. Save applies all tabs together.
- A step can ask for a named state and show one of the entry's pictures or a close-up. Your own text still works. Steps show when a chosen state or picture was removed.
- From a procedure, looking at other states or at the cockpit does not change your step.

**Mentions in actions, and marks for one mention**

- Type `@` in an action's description to mention a switch, instrument, light or display, with a named state, your own text, and a picture or close-up. Descriptions can also use bold, italic and lists.
- Select a mention in an action to see the item's details, then **Back to …** to return. A procedure stays at the same step.
- **Annotate for this mention** draws on the picture or close-up of one mention only. The same picture can point at different things in each place, without another screenshot.
- Marks stay with the picture they were drawn on. If that picture is changed, replaced or removed, you see a warning instead of marks in the wrong place.
- Cockpit details list the actions that mention the item.

Upgrade: **copy the content folder first if you may want to go back.** Stop the container, copy the folder, then change the image version. At the first start, the content is upgraded from format 3 to format 5 in one go. Each line of an action's description becomes a paragraph. Existing entries, pictures and steps are kept. 0.5.0-m4.2 and older versions refuse the upgraded content.

To go back to 0.5.0-m4.2: stop the container, put your copy back in place of the content folder, set the image version to `v0.5.0-m4.2`, and start it. Anything you changed after the upgrade is not in that copy.

## 0.5.0-m4.2 (test version)

- Action details show what the action does, its bindings, cockpit pictures and procedures first. Categories and the DCS ID are at the bottom.
- One pencil button opens **Edit action**, with tabs for the alias and description, the categories and the cockpit pictures. Save applies all tabs together, and Cancel discards them all.
- Cockpit reference is hidden for actions that have no pictures or cockpit entries.

Upgrade: change the image version. The stored content is unchanged, so 0.5.0-m4.1 can still open it.

## 0.5.0-m4.1 (test version)

- A step has one **Details** field instead of an explanation and personal notes. It is always visible in the step you edit and shows several lines.
- Shift+Enter now starts a new line in Details. Before, it did nothing.
- **Draw on it** is now **Annotate**.
- Sources are removed. Credit someone in a picture's caption if you need to.

Upgrade: change the image version. At the first start, the content is upgraded to format 3. Explanations become details. **Personal notes and all source credits in procedures, cockpit entries and pictures are deleted.** Older versions refuse the upgraded content, so copy the content folder first if you may want to go back. A leftover `sources.json` in the content folder is no longer used and can be deleted.

## 0.5.0-m4 (test version)

- Write procedures with sections, step types, explanations, personal notes, pictures and sources.
- Mention DCS actions, switches and instruments with `@`. Steps show the current bindings, so nothing needs rewriting after a new import.
- Learning mode with step navigation, details beside the text, and Resume.
- Cockpit Reference for your own switches, instruments and lights, which do not need a binding.
- Draw arrows, shapes and text on pictures. The original stays unchanged.
- Sources shared by all procedures, with a page or time for each use.
- Action details show cockpit pictures and the procedures that use the action.

The in-flight checklist and the split screen follow in M5. Using one procedure inside another and procedure categories follow in M6.

Upgrade: change the image version. Existing content is kept. Version 0.4.0-m3.2 can still open the content, but ignores procedures and cockpit entries.

## 0.4.0-m3.2 (test version)

- Hardware labels are split at the middle of your marked controls instead of the middle of the picture, and their lines no longer cross.
- **Arrange labels** in the layout editor moves a label to the other side or up and down. Each view has its own arrangement.

Upgrade: change the image version. At the first start, the content is upgraded to format 2. Nothing is lost, but older versions refuse the upgraded content. Copy the content folder first if you may want to go back.

## 0.4.0-m3.1 (test version)

- Add your own devices with one or more pictures each, such as front and back.
- Mark controls on the pictures, with a name and an input for each direction or position.
- Select a control to see its actions, or an action to see every control for it.
- Choose which action labels are shown, by category or one at a time.
- Create, rename, recolour, reorder and delete categories, and choose the categories of an action.

- Fixed: an import window opened right after the first import could lose its chosen files.

Version 0.4.0-m3 was never published. Upgrade: change the image version. Existing content is kept. Do not go back to 0.3.0-m2 after adding hardware except for testing; it ignores the `hardware` folder.

## 0.3.0-m2 (test version)

- Import DCS "Make HTML" reports and `.diff.lua` profiles, with a review before anything is saved.
- Search and filter every command, assigned or not, with its bindings on each device.
- See axis settings, removed defaults, incomplete devices and disagreements between files.
- Give actions your own alias and description.
- Hide devices you do not use. This is remembered per browser.

Changing bindings and exporting profiles follow in M7.

Upgrade: change the image version. Existing content is kept.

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
