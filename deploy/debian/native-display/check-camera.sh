#!/usr/bin/env bash
# Reports discovery without storing frames or acquiring the webcam exclusively.
set -euo pipefail
for plugin in v4l2src webrtcbin; do
  runuser -u kegwall-kiosk -- gst-inspect-1.0 "$plugin" >/dev/null
done
rc=0
runuser -u kegwall-kiosk -- timeout 12s gst-device-monitor-1.0 Video/Source >/dev/null || rc=$?
if [[ "$rc" != 0 ]]; then
  echo "Kegwall: camera discovery probe returned $rc. The browser will retry when devices become available." >&2
  if [[ "$rc" == 139 ]] && [[ -d /sys/module/nouveau ]]; then
    for vendor in /sys/class/drm/card*/device/vendor; do
      if [[ -r "$vendor" && $(cat "$vendor") == 0x10de ]]; then
        echo "Kegwall: GStreamer crashed with an NVIDIA GPU and nouveau loaded. See native-wall.md for driver diagnostics." >&2
        break
      fi
    done
  fi
fi
