#!/usr/bin/env bash
# Switch an existing headless Kegwall Debian appliance to the local X11/Chromium kiosk.
set -euo pipefail

PORT=${1:-8080}
SLUG=${2:-main}
GUEST_ORIGIN=${3:-}
if [[ $# -gt 3 || ! "$PORT" =~ ^[1-9][0-9]{0,4}$ || "$PORT" -gt 65535 || ! "$SLUG" =~ ^[a-zA-Z0-9_-]+$ ]]; then
  echo "Usage: sudo $0 [port] [wall-slug] [https://guest-host[:port]]" >&2
  exit 2
fi
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }

if systemctl is-active --quiet display-manager.service || systemctl is-enabled --quiet display-manager.service; then
  echo "This installer requires the headless Debian appliance. Open /kiosk/$SLUG in your existing desktop session instead." >&2
  exit 1
fi

if [[ -n "$GUEST_ORIGIN" && ! "$GUEST_ORIGIN" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ ]]; then
  echo "Use an HTTPS origin that phones can reach, without a path or trailing slash." >&2
  exit 2
fi

REPO_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
ORIGIN="http://localhost:$PORT"
READY_URL="$ORIGIN/api/health"
curl -fsS --max-time 5 "$READY_URL" >/dev/null || {
  echo "Start the local Kegwall server at $ORIGIN before running setup." >&2
  exit 1
}

read -r -s -p "Presence token from Displays & Presence: " TOKEN
echo
[[ "$TOKEN" =~ ^[a-zA-Z0-9_./+=-]+$ ]] || { echo "Enter a valid presence token." >&2; exit 1; }
# Test the token and zone before stopping the current display. The endpoint streams
# indefinitely on success, so read just the initial HTTP status from a HEAD-less GET.
status=$(curl -s --max-time 2 --output /dev/null --write-out '%{http_code}' \
  --header "Authorization: Bearer $TOKEN" "$ORIGIN/api/presence/stream?wall=$SLUG" || true)
[[ "$status" == 200 ]] || { echo "Presence stream returned HTTP $status. Check the wall slug and token." >&2; exit 1; }

apt-get update -qq
apt-get install -y -qq chromium curl xinit xauth xserver-xorg x11-xserver-utils openbox
id kegwall-kiosk >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin kegwall-kiosk
usermod -aG video,render,input kegwall-kiosk

install -d -m 755 /usr/local/lib/kegwall /etc/kegwall /etc/chromium/policies/managed
install -m 755 "$REPO_DIR/deploy/display-agent.sh" /usr/local/lib/kegwall/display-agent.sh
install -m 755 "$REPO_DIR/deploy/debian/kegwall-kiosk-x11.sh" /usr/local/lib/kegwall/kiosk-x11
install -m 600 /dev/null /etc/kegwall/kiosk-presence-token
printf '%s\n' "$TOKEN" > /etc/kegwall/kiosk-presence-token
unset TOKEN

# Approve video capture for the local Kegwall origin only, including in kiosk mode.
printf '{"VideoCaptureAllowedUrls":["%s"]}\n' "$ORIGIN" > /etc/chromium/policies/managed/kegwall-kiosk.json

cat > /etc/systemd/system/kegwall-kiosk.service <<UNIT
[Unit]
Description=Kegwall all-in-one kiosk (X11 and Chromium)
After=systemd-user-sessions.service network-online.target getty@tty1.service kegwall-wall.service kegwall.service
Wants=network-online.target kegwall.service
Conflicts=getty@tty1.service kegwall-wall.service
ConditionPathExists=/dev/tty1

[Service]
User=kegwall-kiosk
PAMName=login
TTYPath=/dev/tty1
StandardInput=tty-fail
StandardOutput=journal
StandardError=journal
TTYReset=yes
TTYVHangup=yes
TTYVTDisallocate=yes
UtmpIdentifier=tty1
UtmpMode=user
Environment=KEGWALL_URL=$ORIGIN
Environment=KEGWALL_WALL=$SLUG
Environment=KEGWALL_GUEST_ORIGIN=$GUEST_ORIGIN
LoadCredential=presence-token:/etc/kegwall/kiosk-presence-token
ExecStartPre=/bin/sh -c 'until curl -fsS --max-time 5 -o /dev/null $READY_URL; do sleep 2; done'
ExecStart=/usr/bin/startx /usr/local/lib/kegwall/kiosk-x11 -- :0 vt1 -keeptty -nolisten tcp
Restart=always
RestartSec=5
TimeoutStartSec=300
TimeoutStopSec=10

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl disable --now kegwall-wall.service getty@tty1.service 2>/dev/null || true
systemctl enable kegwall-kiosk.service
printf 'chromium\n' > /etc/kegwall/display-mode
systemctl restart --no-block kegwall-kiosk.service
echo "All-in-one kiosk starting at $ORIGIN/kiosk/$SLUG"
echo "Logs are available with journalctl -u kegwall-kiosk -f"
