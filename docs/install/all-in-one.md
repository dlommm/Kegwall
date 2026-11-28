# Hands-free all-in-one kiosk

An OptiPlex 7770 running the Kegwall Debian appliance can show the tap wall,
sleep its built-in panel, wake from webcam motion, and recognize enrolled
pourers. Guests register from their own phones by scanning the wall QR.
Returning guests face the camera while they pour. The kiosk needs no touch input.

## Set up the OptiPlex

1. Update the installed Kegwall checkout and build the web app. Open the Dell
   pop-up webcam and aim it at the person standing at the taps. Keep the PC
   running so the camera can wake the panel.
2. Under **Displays & Presence**, enable camera wake for the kiosk’s wall and
   choose screensaver and screen-off delays. In **Webhook & agent**, copy the
   presence token. Under **Settings → Integrations and alerts**, enable face
   sign-in.
3. Make Kegwall available at a trusted HTTPS address that guests can reach on
   their phones. A phone browser needs a trusted certificate to use its camera.
   The kiosk itself connects to Kegwall on localhost. See
   [reverse proxy and HTTPS](docker.md#reverse-proxy-and-https).
4. From the installed checkout on the OptiPlex, run the setup script and paste the
   presence token when prompted. Substitute your Kegwall port, wall slug and HTTPS
   origin.

   ```sh
   cd /opt/kegwall
   sudo bash scripts/all-in-one-setup.sh 8080 main https://kegwall.example.com
   ```

   This switches the headless appliance’s display service to Chromium and X11.
   Use SSH for setup. If display-token enforcement is on, pair the kiosk once
   with a keyboard and assign it to the same wall slug used in the command.

On a machine with an existing desktop, open
`http://localhost:8080/kiosk/main?guestOrigin=https://kegwall.example.com` in
Chromium and allow the camera. For X11 panel power in that setup, run the
[display agent](display-agent.md#x11-kiosk-xset-dpms) in the same session.

## Local face model and GPU

Chromium runs the selected face model on the OptiPlex. **FaceRes** is the
default and uses about 9 MB of model files with the detector and mesh. Kegwall
loads the selected weights before the first pour and uses WebGL when available,
with a CPU backend if WebGL cannot initialize. See [face model choices and
re-enrollment](../setup/face-sign-in.md#changing-models).

In a Chromium window on the OptiPlex, open `chrome://gpu` and check that WebGL
shows **Hardware accelerated** and that the renderer lists the GTX 1050 if you
want to confirm that specific GPU is in use.

## At the tap

- **New guest.** Scan **Scan to enroll for face sign-in**, enter a name, and
  allow the phone camera. Keep one face in frame. Enrollment creates a profile
  and stores a numeric face template. It never assigns a pour.
- **Returning guest.** Face the OptiPlex camera as you pour. Kegwall checks one
  active tap at a time and can apply a match only to that live pour. A missed or
  ambiguous match follows the tap’s usual attribution fallback. Unclaimed pours
  can be claimed through the phone menu.
- **Idle.** The clock screensaver appears first. At the screen-off deadline, the
  agent tells X11 to turn off the panel. Motion can then wake the display.
  Verify this on the actual unit by waiting for screen-off and walking back in
  front of the camera without touching a mouse or keyboard.

If the display does not wake, check the camera under **Displays & Presence →
Sources** and inspect `journalctl -u kegwall-kiosk -n 80` on the OptiPlex. Motion
needs enough room light for the camera to see it with the panel fully off.
For someone who already has a profile, the existing kiosk enrollment flow or
an administrator can help manage their face data. An administrator can remove
templates from **Users**.

To return to the display-only appliance profile, disable `kegwall-kiosk.service`
and rerun [native wall setup](native-wall.md) with the original wall settings.
