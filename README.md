# FlightBinder

Aircraft learning and control reference for DCS World.

FlightBinder is a self-hosted web app for your control bindings and personal flight procedures. It runs in one Docker container on your own network, without accounts or internet access.

**Status:** early development. Version 0.1.0-m0 only checks the installation. See [ROADMAP.md](ROADMAP.md).

## Install on Unraid

You need the server's LAN address. The examples use `192.168.1.50`.

1. Create the folder `/mnt/user/appdata/flightbinder`. It must be writable by user `99` (nobody) and group `100` (users).
2. In Unraid, open **Docker → Add Container** and enter:

   | Field | Value |
   | --- | --- |
   | Name | `FlightBinder` |
   | Repository | `ghcr.io/ninjanymo/flightbinder:v0.1.0-m0` |
   | Network Type | `Bridge` |
   | WebUI | `http://[IP]:[PORT:8765]` |

3. Choose **Add another Path, Port, Variable, Label or Device** for each of these:

   | Type | Container side | Your value |
   | --- | --- | --- |
   | Port (TCP) | `8765` | `8765` |
   | Path (read/write) | `/data` | `/mnt/user/appdata/flightbinder` |
   | Variable | `FLIGHTBINDER_ALLOWED_HOSTS` | `192.168.1.50:8765` |

4. Select **Apply**, then open `http://192.168.1.50:8765` from any computer on your network.

The page should show the version and **Storage ready**.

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
  ghcr.io/ninjanymo/flightbinder:v0.1.0-m0
```

## Network access

FlightBinder has no login. Anyone who can reach it can use it, so keep it on a trusted network.

- Do not forward its port on your router. For access away from home, use your own VPN.
- The allowed addresses stop unrelated websites from using the app through your browser. They are not a firewall.
- To listen on a single LAN address, publish the port as `192.168.1.50:8765:8765`. On Unraid, remove the port entry and add `-p 192.168.1.50:8765:8765` to **Extra Parameters**.
- To keep out guest or other untrusted networks, block them from this address in your router or firewall.

## Update

1. Read [CHANGELOG.md](CHANGELOG.md) for upgrade notes.
2. In Unraid, change the version in **Repository** and select **Apply**. If you use `dev`, choose **Check for Updates** and then update the container.
3. Reload the page and check the version.

Keep the same folder and port mapping. Never run two versions on the same content folder.

## Your content

Everything you create is stored in the folder mapped to `/data`. FlightBinder does not make backups. To copy or maintain the folder yourself, stop the container first.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "FlightBinder does not recognise this address" | Add the address shown to `FLIGHTBINDER_ALLOWED_HOSTS`. |
| "Permission denied" | Give the user and group named in the message read and write access to the host folder. |
| "The folder does not exist" | Add the path mapping to `/data`. |
| "mapped as read-only" | Change the path's access mode to Read/Write. |
| The page does not open | Check that the container is running and read its log in Unraid. |
| The image cannot be downloaded | Check the version in **Repository** and that the server has internet access. |

The storage check runs once at startup, so restart the container after changing a setting or permission.

## Development

Start with [AGENTS.md](AGENTS.md). The design is described in [ARCHITECTURE.md](ARCHITECTURE.md).
