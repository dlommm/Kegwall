#!/usr/bin/env bash
# Run only inside a disposable Debian 13 container, with the repo mounted read-only.
set -euo pipefail
[[ -e /.dockerenv && ! -e /etc/kegwall ]] || { echo "Requires a clean Docker container" >&2; exit 2; }
cd "$(dirname "$0")/../.."
workspace=$(mktemp -d)
mkdir -p "$workspace/bin" /run/lock
copy="$workspace/repo"
mkdir -p "$copy/scripts" "$copy/deploy"
cp scripts/native-wall-setup.sh "$copy/scripts/"
cp -a deploy/debian "$copy/deploy/"
export PATH="$workspace/bin:$PATH"
cat > "$workspace/bin/apt-get" <<'MOCK'
#!/bin/sh
exit 0
MOCK
cat > "$workspace/bin/systemctl" <<'MOCK'
#!/bin/sh
case "$1" in
  is-enabled) exit 1 ;;
  is-active) [ ! -e /tmp/fail-native-wall ] ;;
esac
MOCK
chmod +x "$workspace/bin/"*
cat > "$copy/deploy/debian/cog/install.sh" <<'MOCK'
#!/bin/sh
echo /opt/kegwall-cog/releases/smoke
MOCK
cat > "$copy/deploy/debian/native-display/check-camera.sh" <<'MOCK'
#!/bin/sh
exit 0
MOCK
for group in input render; do getent group "$group" >/dev/null || groupadd "$group"; done
useradd --system kegwall
install="$copy/scripts/native-wall-setup.sh"

# Fresh, followed by idempotent setup with the same wall and scoped credential.
bash "$install" --port 8088 --slug cellar --guest-origin https://tap.example
grep -Fx 'KEGWALL_ROUTE=kiosk' /etc/kegwall/native-wall.env
grep -Fx 'KEGWALL_DISPLAY_URL=http://localhost:8088/kiosk/cellar?guestOrigin=https%3A%2F%2Ftap.example' /etc/kegwall/native-wall.env
test "$(stat -c '%a %U %G' /etc/kegwall/native-agent.json)" = '640 root kegwall'
test -L /etc/systemd/system/kegwall-wall.service.wants/kegwall-native-display.service
cp /etc/kegwall/native-agent.json "$workspace/agent.json"
bash "$install"
cmp /etc/kegwall/native-agent.json "$workspace/agent.json"

# A failed activation restores the previous route and the matching credential.
touch /tmp/fail-native-wall
if bash "$install" --slug elsewhere; then
  echo "Expected the simulated activation to fail" >&2
  exit 1
fi
rm /tmp/fail-native-wall
grep -Fx 'KEGWALL_WALL=cellar' /etc/kegwall/native-wall.env
cmp /etc/kegwall/native-agent.json "$workspace/agent.json"

# A remote user-specified stock Cog stays wall-only and the local agent is detached.
bash "$install" --url https://tap.example/wall/patio --wall-only
grep -Fx 'KEGWALL_ROUTE=wall' /etc/kegwall/native-wall.env
grep -Fx 'KEGWALL_DISPLAY_URL=https://tap.example/wall/patio?guestOrigin=https%3A%2F%2Ftap.example' /etc/kegwall/native-wall.env
test ! -e /etc/systemd/system/kegwall-wall.service.wants/kegwall-native-display.service
bash "$install" --rollback
cmp /etc/kegwall/native-agent.json "$workspace/agent.json"
grep -Fx 'KEGWALL_WALL=cellar' /etc/kegwall/native-wall.env
