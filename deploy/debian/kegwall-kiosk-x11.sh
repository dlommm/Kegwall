#!/usr/bin/env bash
# xinit client. The presence agent inherits the same display and Xauthority as Chromium.
set -euo pipefail

xset s off
if xset dpms 0 0 0; then
  export SCREEN_ON_CMD='xset dpms force on'
  export SCREEN_OFF_CMD='xset dpms force off'
  KEGWALL_TOKEN=$(cat "${CREDENTIALS_DIRECTORY}/presence-token") \
    /usr/local/lib/kegwall/display-agent.sh &
else
  echo "Kegwall could not enable DPMS. The browser will still show the screensaver and black overlay." >&2
fi

openbox &
URL="$KEGWALL_URL/kiosk/$KEGWALL_WALL"
if [ -n "${KEGWALL_GUEST_ORIGIN:-}" ]; then
  URL+="?guestOrigin=$KEGWALL_GUEST_ORIGIN"
fi

exec /usr/bin/chromium --kiosk --no-first-run --noerrdialogs --disable-session-crashed-bubble \
  --ozone-platform=x11 --disable-background-timer-throttling \
  --disable-renderer-backgrounding --disable-backgrounding-occluded-windows \
  --user-data-dir="$HOME/.kegwall-kiosk" "$URL"
