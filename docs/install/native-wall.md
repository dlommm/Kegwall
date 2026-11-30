# Native Debian display

The native display runs Cog and WPE WebKit in Cage on tty1. On Debian 13, a
local installation opens `/kiosk/<slug>` for monitor-camera motion and face
sign-in. The same installer supports a stock Cog wall at `/wall/<slug>`
for screens that only need the wall.

| Install | Browser | Service |
| --- | --- | --- |
| Debian native all-in-one | Cage and private Cog build | `kegwall-wall.service` |
| Native wall-only | Cage and distro Cog | `kegwall-wall.service` |
| Chromium kiosk | Cage and Chromium | `kegwall-kiosk.service` |
| Existing X11 or external display agent | Host's existing browser | Host's existing agent |

## Install and configure

For a fresh appliance, run the Kegwall native installer with `--native-wall`
or choose the native Debian ISO. Both use the same setup script. For a local
server already installed under `/opt/kegwall`, run:

```sh
sudo bash /opt/kegwall/scripts/native-wall-setup.sh --slug cellar --port 8080
```

Use the slug of the wall you configured. The default for a new install is
`main`. A setup rerun retains the saved slug and mode when the corresponding
flags are omitted. An upgrade from the old stock native unit reads its saved
wall URL. Camera mode requires Debian 13's WPE 2.0 libraries. Use `--wall-only`
on other supported platforms or when the display only needs the wall. For a
remote display, use `--wall-only --url https://your-kegwall.example/wall/cellar`.
Existing display pairing still applies. If pairing enforcement is enabled,
assign the display to the same wall as the local launcher.

In **Displays & Presence**, enable **Local camera wakes it** for that wall and
configure its idle times. Under **Kiosk settings**, save the HTTPS origin that
the guest's phone can reach, for example `https://taproom.example`. Alternatively,
set the initial address with `--guest-origin`. The admin setting takes precedence.
LAN HTTPS works when the phone trusts the certificate and can resolve the
hostname. A TLS reverse proxy should preserve the original Host and set
`X-Forwarded-Proto` to the actual request scheme. Open **Guest registration**
from the admin panel, then scan the code on an actual phone on the guest network
to verify reachability.

The **Connected kiosks** table reports the browser route, current camera state,
camera name, resolution, reported frame rate, last observed frame, last motion
and model readiness. **Test camera and motion** opens the camera for a bounded
test and looks for motion. A configured source can exist while the device is
missing or unable to stream. The zone's agent count tracks power-stream
connections and the hardware readback appears separately. Restart the display
from Admin or run `sudo systemctl restart kegwall-wall`.

Under **Sleep timers**, raise **Minimum motion** to reduce sensitivity. The
default is 5% of the camera frame outside any ignore zones. Try 10–15% if
small changes wake the display. Under **Connected kiosks**, open **Preview &
ignore zones**, take a snapshot, and drag rectangles over the TV or other
areas to exclude. Save the zones, then test motion with the panel off. Zones
apply to camera wake and leave face capture unchanged. The preview requires
a provisioned native kiosk or a paired browser kiosk. Only the requesting
administrator can retrieve the snapshot. The server holds it in memory until
it is read or expires, and the preview clears when its panel closes.

## Backlight control

For a local native install, the installer generates a wall-scoped credential
and loads it into an unprivileged SSE client. This credential is independent of
the external webhook token. The client connects to Kegwall over IPv4 loopback
and can send only three display stages to a local socket. The privileged helper
runs without IP networking and only writes brightness and power for the chosen
sysfs backlight. The server remains the owner of the idle schedule.

By default, the helper selects the sole usable backlight or the sole raw
backlight. Save optional overrides in the root-owned
`/etc/kegwall/backlight.env` and restart the native wall:

```ini
KEGWALL_BACKLIGHT_PROVIDER=auto
KEGWALL_SCREENSAVER_BRIGHTNESS=20
# KEGWALL_BACKLIGHT_DEVICE=<backlight entry from /sys/class/backlight>
```

Use `KEGWALL_BACKLIGHT_PROVIDER=software` for a display without a suitable
backlight. Screensaver brightness is a percentage of the active brightness.
The helper saves that brightness before dimming, writes Linux powerdown value
`4` for off, and restores the saved brightness on wake, disconnect or service
stop. A root-owned baseline under `/var/lib/kegwall-backlight` allows cleanup
after a helper crash or reboot. A power register is only a kernel readback.
Check that the panel actually goes dark and wakes on the target hardware.

External agents, HDMI-CEC, and the Pi and X11 display paths continue to use their
existing commands. The external token can be generated, replaced or revoked in
Displays & Presence. Changing it disconnects external SSE agents and requires
updating the credentials in those integrations.

## Cog build and camera diagnostics

The installer stages the pinned Debian Cog 0.18.4 source, verifies its SHA-256
digest, and compiles the Kegwall patch against the installed Debian WPE
development package. The private prefix includes the WPE package version and
patch digest. Cog and its libraries are kept under
`/opt/kegwall-cog/releases/`. System Cog remains available. Rerun native setup
after a WPE package upgrade to rebuild and validate the installed combination.

The patch grants a read-only mount of `/run/udev/data` inside the camera-enabled
sandbox. This includes non-camera udev metadata so discovery and hotplug can
use the live database. The permission handler grants video-only `getUserMedia`
for the configured loopback kiosk path. The launcher restricts navigation, and
the kiosk response blocks child frames and microphone capture. Browser media
capture tries the default camera and usable alternatives. Motion processing
samples a small canvas regardless of capture resolution.

Run the camera discovery check as root, or inspect the kiosk's logs:

```sh
sudo bash /opt/kegwall/deploy/debian/native-display/check-camera.sh
sudo journalctl -u kegwall-wall -u kegwall-native-display -u kegwall-backlight -b
sudo -u kegwall-kiosk gst-device-monitor-1.0 Video/Source
```

Choose an alternate camera using its browser device ID from the diagnostics
table. The browser exposes device modes and labels differently across engines.
Physical V4L2 device numbers can change after reboot.

Driver diagnostics are separate from camera negotiation. On hybrid NVIDIA
hardware compare the bound driver using `lspci -nnk`, inspect kernel logs, and
reproduce the GStreamer discovery failure as the kiosk user before changing
drivers. Debian's `nvidia-detect` can identify the supported driver package.
Check Secure Boot and MOK requirements, installed kernel headers and
`dkms status`, and retain a working boot entry before switching. The installer
reports the NVIDIA/nouveau combination when the GStreamer probe crashes.
Driver installation and GPU selection remain under OS administration. See the
[Debian trixie Cog packaging](https://packages.debian.org/source/trixie/cog).

## Upgrade and rollback

Installations with the current native updater stage display changes from the
official release tag and restart the wall after the backend passes its health
check. Installations with the pre-remediation updater need a one-time rerun of
`pi-install.sh --native-wall` to install the updated updater. The native setup
script can also be run directly to update only the display units and Cog.

On a host with experimental camera overrides, inspect the unit first:

```sh
sudo systemctl cat kegwall-wall
```

Review the listed files and run native setup with `--migrate-camera-overrides`
to archive the known camera-test drop-ins and stop the experimental root
display agent. Setup leaves other drop-ins in place and stops if they override
the browser launch or sandbox policy. The rollback snapshot keeps the settings,
credential and prior display unit. It skips restoring sandbox-disable and
grant-all camera overrides. Back up the host configuration before migrating.

```sh
sudo bash /opt/kegwall/scripts/native-wall-setup.sh --rollback
```

To recover a dark panel without changing the installed route, stop the native
agent and helper or stop the kiosk. The helper's cleanup restores active power
and saved brightness:

```sh
sudo systemctl stop kegwall-wall.service
```

For kiosk and hardware test steps, see [Native acceptance checks](native-acceptance.md).
