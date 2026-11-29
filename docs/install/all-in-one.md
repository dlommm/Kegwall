# All-in-one kiosk

An all-in-one PC can show the tap wall, dim and sleep its built-in panel, wake
from camera motion, and recognize enrolled pourers. The PC stays running while
the display sleeps.

## Debian native setup

1. Install Kegwall with `--native-wall` or boot the Kegwall Debian ISO. On an
   existing Debian 13 appliance, run native setup with the port and wall slug
   for that display. Open a retractable webcam before testing. [Native setup and rollback](native-wall.md)
2. In **Displays & Presence**, enable **Local camera wakes it** and set the
   screensaver and screen-off delays. The native installer provisions a
   display-power credential. In **Settings → Integrations and alerts**, enable
   face sign-in if guests should be able to register.
3. Under **Kiosk settings**, set an HTTPS address that phones on the guest
   network can reach and trust. If display pairing is enforced, assign the
   monitor to the configured wall. Verify physical sleep and wake on the
   appliance. [Native acceptance checks](native-acceptance.md)

## At the tap

- **New guest.** Scan the enrollment QR, enter a name or sign in, and consent.
  Enter the code from the phone at the monitor by keyboard or touch. The
  monitor captures the samples and the phone confirms when they are saved.
  [Guest enrollment and face data](../setup/face-sign-in.md#register-from-a-phone-using-the-monitor-camera)
- **Returning guest.** Face the camera while you pour. Matching runs during a
  single eligible live pour. An unknown or ambiguous match falls back to the
  usual attribution and manual claim flow.
- **Idle.** The clock appears at the screensaver deadline. A supported sysfs
  backlight then powers the panel down at the screen-off deadline. Motion can
  wake the display when there is enough ambient light for the camera.

The browser uses the selected local model with WebGL when available and CPU as
a fallback. The admin diagnostics report the backend in use.
[Face model choices](../setup/face-sign-in.md#changing-models)

## Existing X11 kiosks

The X11 setup remains available for deployments that use its display power
commands. On a headless Kegwall appliance, the existing X11 installer takes a
port, wall slug and reachable guest origin, then prompts for the external
presence token:

```sh
cd /opt/kegwall
sudo bash scripts/all-in-one-setup.sh 8080 main https://kegwall.example.com
```

For an existing desktop session, open `/kiosk/<slug>` in the installed browser
and configure the agent for that session. [X11 display agent](display-agent.md#x11-kiosk-xset-dpms)
