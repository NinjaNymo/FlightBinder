# FlightBinder

Aircraft learning and control reference for DCS World.

FlightBinder is a self-hosted web app for your control bindings and personal flight procedures. It runs in one Docker container on your own network, without accounts or internet access.

**Status:** early development. Version 0.5.0-m4.6.2 lets you import DCS control exports, mark your controls on pictures of your own hardware, look up bindings in both directions, build a virtual cockpit from your own screenshots, and write step-by-step procedures that always show your current bindings. See [ROADMAP.md](ROADMAP.md).

## Install on Unraid

You need the server's LAN address. The examples use `192.168.1.50`.

1. Create the folder `/mnt/user/appdata/flightbinder`. It must be writable by user `99` (nobody) and group `100` (users).
2. In Unraid, open **Docker → Add Container** and enter:

   | Field | Value |
   | --- | --- |
   | Name | `FlightBinder` |
   | Repository | `ghcr.io/ninjanymo/flightbinder:v0.5.0-m4.6.2` |
   | Network Type | `Bridge` |
   | WebUI | `http://[IP]:[PORT:8765]` |

3. Choose **Add another Path, Port, Variable, Label or Device** for each of these:

   | Type | Container side | Your value |
   | --- | --- | --- |
   | Port (TCP) | `8765` | `8765` |
   | Path (read/write) | `/data` | `/mnt/user/appdata/flightbinder` |
   | Variable | `FLIGHTBINDER_ALLOWED_HOSTS` | `192.168.1.50:8765` |

4. Select **Apply**, then open `http://192.168.1.50:8765` from any computer on your network.

The page should offer to add your first aircraft. If the content folder cannot be used, it explains why.

Use the tag `dev` instead of a version to follow the newest test version. There is no stable release yet, so `latest` does not exist.

### Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `FLIGHTBINDER_ALLOWED_HOSTS` | none | Addresses you type in the browser, separated by commas and including the port: `192.168.1.50:8765,tower.local:8765`. Add any name or address you use through a VPN. |
| `FLIGHTBINDER_PORT` | `8765` | Port inside the container. Normally left alone. To use another port on Unraid, change your side of the port mapping and update the allowed addresses. |
| `FLIGHTBINDER_DATA_DIR` | `/data` | Content folder inside the container. Normally left alone. |

To run as another user, add `--user <user id>:<group id>` to **Extra Parameters** (visible in Advanced View) and give that user access to the content folder.

### Other Docker hosts

```sh
docker run -d --name flightbinder \
  -p 192.168.1.50:8765:8765 \
  -v /path/to/flightbinder:/data \
  -e FLIGHTBINDER_ALLOWED_HOSTS=192.168.1.50:8765 \
  ghcr.io/ninjanymo/flightbinder:v0.5.0-m4.6.2
```

## Network access

FlightBinder has no login. Anyone who can reach it can use it, so keep it on a trusted network.

- Do not forward its port on your router. For access away from home, use your own VPN.
- The allowed addresses stop unrelated websites from using the app through your browser. They are not a firewall.
- To listen on a single LAN address, publish the port as `192.168.1.50:8765:8765`. On Unraid, remove the port entry and add `-p 192.168.1.50:8765:8765` to **Extra Parameters**.
- To keep out guest or other untrusted networks, block them from this address in your router or firewall.

## Update

1. Read [CHANGELOG.md](CHANGELOG.md) for upgrade notes. If the content format changes, stop the container and copy the content folder first. Going back to the older version needs that copy.
2. In Unraid, change the version in **Repository** and select **Apply**. If you use `dev`, choose **Check for Updates** and then update the container.
3. Reload the page and check the version in **Settings**.

Keep the same folder and port mapping. Never run two versions on the same content folder.

## Import your DCS controls

FlightBinder reads copies of files that you export. It never opens or changes your DCS folders.

1. In DCS, open the controls for one aircraft and choose **Make HTML**. This creates one report per device.
2. Optionally save each device's profile, which gives a `.diff.lua` file. Only these files contain axis settings such as curves.
3. In FlightBinder, select the aircraft, open **Actions & Bindings → Import** and choose all the files together.
4. Check the review. If a profile matches exactly one device, that device is suggested. Confirm and select **Import**.

You can import again at any time, including a single device. Your aliases, descriptions, categories and pictures are kept. Binding changes made in DCS appear only after a new import.

Select an action to see its bindings, cockpit pictures and the procedures that use it. The pencil opens **Edit action**, where you can give it an alias and description, choose its categories and add cockpit pictures. Type `@` in the description to mention a switch, instrument, light or display, just as in a procedure. When you read the action, select the mention to see its details, and **Back to …** to return to the action.

## Map your hardware

Open **Hardware** and add your joystick, throttle or macropad. All aircraft share these layouts.

1. Choose the device's name in DCS. The list comes from your imported files. For a macropad that types keys, choose **Keyboard**.
2. Add a picture (PNG, JPEG or WebP, up to 15 MB) or a blank view. Add more views, such as front and back, for buttons that one picture cannot show.
3. Choose an input under **Not marked yet**, then click its button on the picture. Drag instead to set the size of the area.
4. Give the control a name. For a hat or switch, add one entry for each direction or position.
5. To show the same control in another view, open that view, select the control and choose **Mark in …**.
6. Optionally choose **Arrange labels** to move a label to the other side, or up and down.
7. Select **Save layout**.

In the Hardware view, select a control to see its actions, or an action to see where it is. The list on the right chooses which labels are shown. Hold Ctrl and turn the mouse wheel to zoom, and drag the background to move around.

Your pictures stay on your server. FlightBinder does not detect button presses, and changing a layout never changes a binding.

## Write and learn procedures

Open **Procedures → Create procedure** and write one step per line. Press Enter for the next step.

- Type `@` to mention a DCS action, switch, instrument, light or display. Keep typing to search. If a cockpit item does not exist yet, create it from the same list.
- Select a mention to say what the step expects. Choose one of the item's named states or type your own text, such as 3000 RPM. You can also choose a picture or a close-up to show. **Automatic** uses the picture of the state, or else a general picture or close-up of the item. It never picks a picture that is marked as showing another state.
- **Annotate for this mention** draws on the picture or close-up that a cockpit mention shows, for that mention only. Two mentions of the same HUD can point at different things on the same picture. The picture itself and its own annotations stay unchanged. These annotations are saved with the procedure or action, and never move to another picture.
- **Show picture** shows the picture of a cockpit mention below its line, both while you write and when you read. Select the picture to enlarge it. It is off until you turn it on, and works in instructions, details and action descriptions.
- **Details** holds a longer explanation, with as many lines as you need. **Add pictures** attaches screenshots, and **Annotate** draws arrows, shapes and text on them. Select **Move** to drag an annotation to another place, or choose it in the list and use the arrow keys. If you want to credit someone, use the caption.
- Drag the handle beside a step to move it, also into another section.
- **Preview** shows the procedure as you will read it, without saving.

**Learn** shows the whole procedure with your current bindings. Move with **Previous** and **Next** or the left and right arrow keys. Select a mention to see its details beside the step. **Resume** returns to the step you read last in that browser.

## Build your cockpit reference

**Cockpit Reference** holds your own switches, instruments, lights and panels. **Reference list** shows them in alphabetical order, and **Virtual cockpit** shows them on your own screenshots.

1. Open **Cockpit Reference → Virtual cockpit** and add one or more screenshots, such as one for each panel.
2. Drag around an item to mark it, or click to repeat the last size.
3. Choose its entry, or type a new name to create one. A new entry is saved right away. The regions are saved with **Save cockpit**.

Select an item to see its details. The pencil opens its editor, where you can add a description, pictures, related actions and named states, such as ON and OFF. Everything except the name is optional. **Delete entry** is in the same window. Each marked region also gives the item a close-up, so you do not need to crop pictures yourself.

### Panels inside panels

Any item can have a detailed view with its own regions, such as a radio with its knobs. The radio stays an ordinary item, and so does every knob.

1. Edit the item and open **Detailed view**. Use its region in the cockpit, one of its pictures, a new upload, or a view you already have. Pictures are never copied or changed. You can also select a region in **Edit cockpit** and choose **Add detailed view**.
2. Save, then select **Explore panel** in the item's details. To mark what is inside, select **Edit cockpit** in the virtual cockpit, or **Edit panel** if the panel opened in a window above a procedure or action. Items inside can have detailed views too.
3. Double-click an item with a layers symbol to open its detailed view. The path above the picture leads back up, and **Also in** shows other places that contain the same panel.

**Unlink**, or **Move to top level** in the cockpit editor, keeps a detailed view as an ordinary view. If you delete an item, its detailed view moves to the top level as well. A detailed view made from a region keeps showing the original screenshot, even if you replace the picture it came from.

## Your content

Everything you create is stored as readable files in the folder mapped to `/data`, described in [DATA_MODEL.md](DATA_MODEL.md). The selected aircraft and page are remembered separately by each browser. FlightBinder does not make backups. To copy or maintain the folder yourself, stop the container first.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "FlightBinder does not recognise this address" | Add the address shown to `FLIGHTBINDER_ALLOWED_HOSTS`. |
| "Permission denied" | Give the user and group named in the message read and write access to the host folder. |
| "The folder does not exist" | Add the path mapping to `/data`. |
| "mapped as read-only" | Change the path's access mode to Read/Write. |
| "This content uses format …" | The content was saved by a newer version. Install that version or a newer one. |
| "Changed somewhere else" | Someone saved the same aircraft while you were editing. Choose which name to keep. |
| "Some aircraft could not be read" | The named file is damaged. Correct it or restore it from your own copy. |
| "This profile does not match …" | The profile belongs to another device, or was saved at a different time than the report. Choose another device or export both again. |
| A device is marked "Incomplete" | Only its profile was imported. Import its HTML report too. |
| "Location not marked" | The binding is known, but its button is not marked. Add it in **Hardware → Manage devices → Edit layout**. |
| A device shows no actions | Check **Device in DCS** in its layout, and that this aircraft's report for the device is imported. |
| A mention is underlined in orange | The item, or the state or picture chosen for the mention, was removed or replaced. Edit the step or description and select the mention to see which, then choose another. |
| "The annotations for this mention are on another picture" | You chose another picture after drawing, or **Automatic** now shows another one. Select **Use the annotated picture** to go back, or **Clear annotations** to draw on the new one. |
| "The cockpit picture was replaced after the annotations …" | The annotations no longer fit the new screenshot. Select **Clear annotations**, then draw them again. |
| An item is missing when you link a region | In a detailed view, items that contain that view are not listed, because a panel cannot contain itself. |
| The page does not open | Check that the container is running and read its log in Unraid. |
| The image cannot be downloaded | Check the version in **Repository** and that the server has internet access. |

The storage check runs once at startup, so restart the container after changing a setting or permission.

## Development

Start with [AGENTS.md](AGENTS.md). The design is described in [ARCHITECTURE.md](ARCHITECTURE.md).
