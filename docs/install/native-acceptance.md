# Native display acceptance checks

Record the OS release, kernel, Cog and WPE versions, adapter, camera, and whether
each step was performed in a container, browser simulator, VM or on a physical
kiosk. Report camera discovery, frame delivery, motion and face attribution
independently.

1. **Fresh install and upgrade.** Boot the Debian ISO, finish first boot and verify
   the expected configured `/kiosk/<slug>`. Check the backend, wall and native
   display-agent units. Rerun setup and verify it retains the configured wall,
   paired browser and credential. Test an upgrade with legacy camera drop-ins and
   the explicit migration flag. Positively test rollback and reboot. Repeat with
   an Intel-only system and a supported hybrid system, as available. Verify wall-only
   Cog, external displays, Pi, Docker and X11 independently.
2. **Sandbox.** Check bubblewrap children, seccomp and the read-only udev database
   mount in the WebKit sandbox. Verify video permission on the exact kiosk path.
   Check that audio, screen capture, child frames, unrelated origins and external
   navigation are denied. Confirm that no sandbox-disable environment setting is
   present in the running wall service.
3. **Capture.** Test a 1080p MJPEG camera and a raw-only low-resolution camera.
   Observe changing frame counts, then trigger motion and observe its timestamp.
   Disconnect and reconnect the camera. Test more than one camera, a preferred
   device, denied permission, and a busy camera. Check that motion and capture
   share the local source. Stop the wall before any exclusive V4L2 test and start
   it again afterward. Save no frames.
4. **Physical display.** Verify active → dim → off, motion while off, and wake by
   touch, pour and admin. Check actual darkness and brightness, including after
   several cycles and dim/off restart. Try low ambient light. Stop the backend and
   observe watchdog recovery. Kill the agent and helper independently, and test
   kiosk stop/start, invalid credentials, ambiguous or missing backlights and
   failed sysfs writes. Compare physical behavior with the reported readback.
5. **Guest enrollment.** Scan the actual QR over trusted LAN HTTPS. Test the
   missing HTTPS setting, entering the wrong code, cancellation from each device,
   two phones for one wall, guest reload, expiry and kiosk or backend restart.
   Confirm the phone never opens its camera in monitor mode. Check the local
   preview and sample count, poor lighting, camera failure, wrong wall, model
   changes and failed saves. Verify both devices report success after the database
   commit and only one profile exists. Sign in with existing credentials or claim
   the new drinker-only login. Sign out and delete face templates as the account
   owner. Verify the explicit phone-camera fallback separately.
6. **Live pour.** Use a single eligible pour for a known person, then test unknown,
   ambiguous and multiple faces and simultaneous pours. Verify the manual claim
   path. Switch models and verify prior enrollments reappear when switching back.
   Inspect request logs and support output for accidental credentials, embeddings
   or frames. Verify display power returns to server-owned timing after enrollment.
