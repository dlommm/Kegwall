#!/usr/bin/env bash
# Kegwall native installer — one shot, idempotent-ish, INTERACTIVE.
#
# Runs on any Debian-family host (arm64 or amd64):
#   - Raspberry Pi 4/5 (arm64)
#   - an amd64 mini PC / Intel NUC on Debian 13 (bare metal, no Docker)
# It's arch-agnostic — Node 24 comes from NodeSource for the detected arch, and every
# systemd unit + apt/OS-update path works the same on both. Pi-only hardware extras
# (vcgencmd undervoltage flags, PMIC watts) simply don't appear on an amd64 box; CPU
# temperature still shows via coretemp/k10temp and power via RAPL (see core/hostStats.ts).
# `scripts/install.sh` is a neutral-named symlink to this file for local mini-PC runs.
#
#   curl -fsSL https://raw.githubusercontent.com/dlommm/Kegwall/main/scripts/pi-install.sh \
#     | sudo bash
#
# Run with no flags it asks a handful of questions on the terminal; every flag it
# would ask about can also be passed directly (automation / re-runs), and any flag
# you pass is simply not asked about:
#   --dir /opt/kegwall     install directory
#   --port 8080            HTTP port
#   --repo-url <url>       git remote
#   --ref <branch|tag|sha> pin the checkout instead of the newest release tag (testing / pinning)
#   --with-ble             Bluetooth fallback for Kegtron devices (Gen 1 + Pro)
#   --kiosk                KIOSK MODE: this Pi's screen boots into the tap wall
#                          (no desktop needed — cage compositor via
#                          pi-tablet-setup.sh --local). Without it: SERVER MODE —
#                          the HDMI output just shows the normal login terminal.
#                          Kiosk mode defaults to the CHROMIUM display client.
#   --native-wall          KIOSK MODE using the lightweight NATIVE client — cog
#                          (WPE WebKit) on a cage compositor instead of chromium.
#                          Renders the same web wall in a much lighter engine
#                          (smaller footprint, faster boot). Works on Pi arm64 and
#                          amd64 mini-PCs. Implies --kiosk. Delegates to
#                          scripts/native-wall-setup.sh. See docs/install/native-wall.md.
#   --wall-slug <slug>     deprecated alias for --kiosk (slug is always 'main' now —
#                          the first-run wizard creates that wall)
#   --os-updates off|auto  OS (apt) update mode; 'auto' installs unattended-upgrades
#   --auto-reboot          with --os-updates auto: let the OS reboot itself at 04:00
#                          when an update requires it
#   --non-interactive      never prompt; flags/defaults only
#
# Installs: Node 24 (NodeSource) + build toolchain, a `kegwall` system user, the app
# checked out at its LATEST RELEASE TAG under --dir, and these systemd units:
#   kegwall.service            the server
#   kegwall-update.{service,path}     app self-update  (DATA_DIR/update-requested)
#   kegwall-os-update.{service,path}  OS apt update    (DATA_DIR/os-update-requested)
#   kegwall-reboot.{service,path}     UI-requested reboot (DATA_DIR/reboot-requested)
# The three trigger files are written by the admin UI; the path units run the
# privileged work — the app itself needs no privileges. The OS-update/reboot pairs
# are ALWAYS installed (inert until the app writes a trigger; the in-app setting is
# the real gate — conditional installation would only create version skew).
#
# Uninstall: systemctl disable --now kegwall kegwall-update.path
#   kegwall-os-update.path kegwall-reboot.path kegwall-kiosk kegwall-wall 2>/dev/null;
#   rm /etc/systemd/system/kegwall*.{service,path} /usr/local/bin/kegwall-*.sh;
#   rm -rf /etc/kegwall /etc/kegwall-wall;
#   systemctl enable --now getty@tty1; deluser kegwall; deluser kegwall-kiosk;
#   rm -rf <dir> (DATA lives in <dir>/data — back it up first).
set -euo pipefail

DIR=/opt/kegwall
PORT=8080
REPO_URL=https://github.com/dlommm/Kegwall.git
REF=""            # --ref <branch|tag|sha>: pin the checkout (default: newest release tag)
WITH_BLE=0
KIOSK=0
NATIVE_WALL=0
OS_UPDATES=off
AUTO_REBOOT=0
NON_INTERACTIVE=0
# Track which values arrived as flags — prompts only fill the unset ones.
PORT_SET=0 BLE_SET=0 KIOSK_SET=0 OS_SET=0 REBOOT_SET=0 NATIVE_SET=0

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --port) PORT="$2"; PORT_SET=1; shift 2 ;;
    --repo-url) REPO_URL="$2"; shift 2 ;;
    --ref) REF="$2"; shift 2 ;;
    --with-ble) WITH_BLE=1; BLE_SET=1; shift ;;
    --kiosk) KIOSK=1; KIOSK_SET=1; shift ;;
    --native-wall) NATIVE_WALL=1; NATIVE_SET=1; KIOSK=1; KIOSK_SET=1; shift ;; # native implies kiosk
    --wall-slug) KIOSK=1; KIOSK_SET=1; shift 2 ;; # deprecated alias; slug is 'main'
    --os-updates) OS_UPDATES="$2"; OS_SET=1; shift 2 ;;
    --auto-reboot) AUTO_REBOOT=1; REBOOT_SET=1; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    *) echo "Unknown flag: $1" >&2; exit 2 ;;
  esac
done
case "$OS_UPDATES" in off|auto) ;; *) echo "--os-updates must be 'off' or 'auto'" >&2; exit 2 ;; esac

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }

# --- Interactive prompts -----------------------------------------------------------
# Under `curl | sudo bash` STDIN IS THE SCRIPT — reading it would eat script text and
# `[ -t 0 ]` is false. So: open fd 3 from the controlling terminal once, print
# prompts to /dev/tty (stdout may be piped too), read answers from fd 3. No tty
# (CI, ssh without pty) → silently fall back to flags/defaults and print them.
INTERACTIVE=0
if [ "$NON_INTERACTIVE" -eq 0 ] && { exec 3</dev/tty; } 2>/dev/null; then INTERACTIVE=1; fi

ask() { # ask <prompt> <default> → echoes the answer
  local ans
  printf '%s [%s]: ' "$1" "$2" >/dev/tty
  IFS= read -r ans <&3 || ans=''
  printf '%s' "${ans:-$2}"
}
ask_yn() { # ask_yn <prompt> <Y|N> → echoes 1/0
  local d ans
  d=$([ "$2" = Y ] && echo Y/n || echo y/N)
  ans=$(ask "$1 ($d)" "$2")
  case "$ans" in [yY]*) echo 1 ;; *) echo 0 ;; esac
}

if [ "$INTERACTIVE" -eq 1 ]; then
  echo "Kegwall guided install — press Enter to accept the defaults." >/dev/tty
  [ "$PORT_SET" -eq 0 ] && PORT=$(ask "HTTP port for the server" "$PORT")
  [ "$BLE_SET" -eq 0 ] && WITH_BLE=$(ask_yn "Enable Bluetooth fallback for Kegtron devices (Gen 1 + Pro)?" N)
  [ "$KIOSK_SET" -eq 0 ] && KIOSK=$(ask_yn "Kiosk mode — show the tap wall on THIS screen at boot? (No = server mode, terminal on HDMI)" N)
  # Which display client, only when kiosk is on and the flag didn't already decide. Chromium is
  # the tested default; native = cog / WPE WebKit, lighter (docs/install/native-wall.md).
  if [ "$KIOSK" -eq 1 ] && [ "$NATIVE_SET" -eq 0 ]; then
    NATIVE_WALL=$(ask_yn "Use the lighter NATIVE wall client (cog / WPE WebKit) instead of chromium? (No = chromium)" N)
  fi
  [ "$OS_SET" -eq 0 ] && { [ "$(ask_yn "Keep the OS updated automatically (unattended-upgrades)?" N)" -eq 1 ] && OS_UPDATES=auto || OS_UPDATES=off; }
  if [ "$OS_UPDATES" = auto ] && [ "$REBOOT_SET" -eq 0 ]; then
    AUTO_REBOOT=$(ask_yn "Reboot automatically (04:00) when an OS update requires it?" N)
  fi
  {
    echo
    echo "  Install dir:   $DIR"
    echo "  Port:          $PORT"
    echo "  BLE fallback:  $([ "$WITH_BLE" -eq 1 ] && echo yes || echo no)"
    echo "  Display:       $([ "$KIOSK" -eq 1 ] && echo "kiosk mode ($([ "$NATIVE_WALL" -eq 1 ] && echo 'native cog/WPE' || echo 'chromium') tap wall)" || echo 'server mode (terminal on HDMI)')"
    echo "  OS updates:    $OS_UPDATES$([ "$OS_UPDATES" = auto ] && [ "$AUTO_REBOOT" -eq 1 ] && echo ' + auto-reboot')"
    echo
  } >/dev/tty
  [ "$(ask_yn "Proceed?" Y)" -eq 1 ] || { echo "Aborted." >&2; exit 1; }
else
  echo "==> Non-interactive: dir=$DIR port=$PORT ble=$WITH_BLE kiosk=$KIOSK os-updates=$OS_UPDATES auto-reboot=$AUTO_REBOOT"
fi

# Arch/host is informational only — the install path is identical on arm64 (Pi) and amd64
# (mini PC / NUC). NodeSource ships Node 24 for both; nothing below is Pi-specific.
ARCH="$(dpkg --print-architecture 2>/dev/null || uname -m)"
if grep -qi raspberry /proc/cpuinfo /sys/firmware/devicetree/base/model 2>/dev/null; then
  HOST_KIND="Raspberry Pi"
elif [ "$ARCH" = "amd64" ] || [ "$ARCH" = "x86_64" ]; then
  HOST_KIND="amd64 mini PC / NUC"
else
  HOST_KIND="$ARCH host"
fi
echo "==> Detected: $HOST_KIND ($ARCH) — installing natively (no Docker)"

echo "==> Installing packages"
apt-get update -qq
apt-get install -y -qq curl git ca-certificates python3 make g++

# Auto-set the system timezone from the server's geo-IP location so the wall clock + logs use LOCAL
# time — the unattended install leaves the box on UTC. Only when it's still on the UTC default (never
# clobber a timezone someone deliberately set). Best-effort + non-fatal; override anytime with:
#   sudo timedatectl set-timezone <Area/City>
CUR_TZ=$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || echo UTC)
case "$CUR_TZ" in
  UTC|Etc/UTC|"")
    GEO_TZ=$(curl -fsSL --max-time 6 "http://ip-api.com/line?fields=timezone" 2>/dev/null || true)
    if [ -n "$GEO_TZ" ] && [ -f "/usr/share/zoneinfo/$GEO_TZ" ]; then
      timedatectl set-timezone "$GEO_TZ" 2>/dev/null \
        || { ln -sf "/usr/share/zoneinfo/$GEO_TZ" /etc/localtime; echo "$GEO_TZ" > /etc/timezone; }
      echo "==> Timezone set to $GEO_TZ (from geo-IP)"
    fi
    ;;
esac
if ! command -v node >/dev/null || [ "$(node -e 'console.log(process.versions.node.split(".")[0])')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs
fi
if [ "$WITH_BLE" -eq 1 ]; then
  apt-get install -y -qq bluetooth bluez libbluetooth-dev libudev-dev
  # A soft-rfkill'd or disabled adapter reports state poweredOff to the scanner and
  # nothing ever scans — make sure it's actually on (idempotent, harmless if it was).
  rfkill unblock bluetooth 2>/dev/null || true
  systemctl enable --now bluetooth 2>/dev/null || true
  # Persist adapter-on across reboots. Some hosts (seen on Intel NUCs) ship BlueZ with
  # AutoEnable off, so the adapter stays POWEREDOFF and the scanner waits forever.
  BT_CONF=/etc/bluetooth/main.conf
  if [ -f "$BT_CONF" ]; then
    if grep -qE '^[[:space:]]*#?[[:space:]]*AutoEnable[[:space:]]*=' "$BT_CONF"; then
      sed -i 's/^[[:space:]]*#\?[[:space:]]*AutoEnable[[:space:]]*=.*/AutoEnable=true/' "$BT_CONF"
    elif grep -q '^\[Policy\]' "$BT_CONF"; then
      sed -i '/^\[Policy\]/a AutoEnable=true' "$BT_CONF"
    else
      printf '\n[Policy]\nAutoEnable=true\n' >> "$BT_CONF"
    fi
    systemctl restart bluetooth 2>/dev/null || true
  fi
  # Power it on now, too (immediate — AutoEnable covers the next boot).
  bluetoothctl power on 2>/dev/null || hciconfig hci0 up 2>/dev/null || true
fi

echo "==> Creating kegwall user + checkout"
id kegwall >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin kegwall
if [ ! -d "$DIR/.git" ]; then
  # FULL clone on purpose — the updater resolves release tags. Handle a pre-existing NON-empty $DIR
  # (e.g. leftovers from a failed run): git clone refuses a non-empty target, so clone into a temp
  # and relocate the .git, then restore the tree — instead of erroring out.
  if [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
    echo "==> $DIR exists and is non-empty — cloning in place"
    TMP=$(mktemp -d)
    git clone "$REPO_URL" "$TMP/repo"
    mv "$TMP/repo/.git" "$DIR/.git"
    rm -rf "$TMP"
    git -C "$DIR" reset --hard HEAD
  else
    git clone "$REPO_URL" "$DIR"
  fi
else
  # Re-running over an existing checkout: point it at REPO_URL (installs from before the move to
  # GitHub still track the old GitLab remote) and refresh tags. --force because the release tags
  # were re-created on GitHub, so same-named tags may point at different commits.
  git -C "$DIR" remote set-url origin "$REPO_URL"
  git -C "$DIR" fetch --tags --force --prune --prune-tags origin
fi
chown -R kegwall: "$DIR"
cd "$DIR"
# Install a RELEASE, not main — the reported version then matches the release feed the in-app
# update check reads. Skip prerelease tags (they contain '-'). --ref overrides this to pin an exact
# branch/tag/sha (used by the unattended-install ISO to test a branch, or to pin a version).
if [ -n "$REF" ]; then
  echo "==> Checking out pinned ref $REF"
  sudo -u kegwall git fetch --force origin "$REF" 2>/dev/null || sudo -u kegwall git fetch --tags origin
  sudo -u kegwall git checkout --force "$REF"
  sudo -u kegwall git reset --hard "origin/$REF" 2>/dev/null || true # advance a branch to remote HEAD; harmless for a tag/sha
  TAG="$REF"
else
  TAG=$(sudo -u kegwall git tag -l 'v*' --sort=-v:refname | grep -v -- - | head -1)
  [ -n "$TAG" ] || { echo "No release tags found in $REPO_URL" >&2; exit 1; }
  echo "==> Checking out $TAG"
  sudo -u kegwall git checkout --force "$TAG"
fi
sudo -u kegwall npm ci || sudo -u kegwall npm ci --omit=optional
sudo -u kegwall npm run build
sudo -u kegwall mkdir -p "$DIR/data"

# Capability grants on the node binary (one setcap, not systemd AmbientCapabilities:
# file capabilities CLEAR ambient ones at exec, so with BLE's cap_net_raw present an
# ambient bind grant would be silently dropped — one mechanism covers every combo):
#   cap_net_raw           BLE scanning (raw HCI socket)
#   cap_net_bind_service  ports below 1024 (e.g. plain http://pi/ on port 80) — the
#                         kegwall user can't bind them otherwise and the server
#                         crash-loops with EACCES
# NOTE: a Node upgrade replaces the binary — re-run this script (or the setcap)
# afterwards.
NODE_CAPS=""
[ "$WITH_BLE" -eq 1 ] && NODE_CAPS="cap_net_raw"
[ "$PORT" -lt 1024 ] && NODE_CAPS="${NODE_CAPS:+$NODE_CAPS,}cap_net_bind_service"
if [ -n "$NODE_CAPS" ]; then
  setcap "${NODE_CAPS}+eip" "$(readlink -f "$(command -v node)")"
fi

echo "==> Installing systemd units"
cat > /etc/systemd/system/kegwall.service <<UNIT
[Unit]
Description=Kegwall tap wall server
After=network-online.target
Wants=network-online.target

[Service]
User=kegwall
WorkingDirectory=$DIR
Environment=NODE_ENV=production
Environment=DATA_DIR=$DIR/data
Environment=PORT=$PORT
Environment=KEGWALL_INSTALL=native
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/kegwall-update.sh <<UPDATER
#!/usr/bin/env bash
# Kegwall native updater — fired by kegwall-update.path when the admin UI writes
# DATA_DIR/update-requested. Runs as root (systemd), does the git/npm work as the
# kegwall user, restarts the service, rolls back on failure.
set -euo pipefail
DIR="$DIR"
TRIGGER="\$DIR/data/update-requested"
# Progress file — GET /api/system/update-status reads it so the admin UI can show
# WHICH phase the background update is in instead of a mute "updating…" banner.
# Written world-readable by root, read by the (still-running, old) server process.
STATUS="\$DIR/data/update-status"
status() { echo "\$1" > "\$STATUS"; chmod 644 "\$STATUS"; }

[ -f "\$TRIGGER" ] || exit 0
REQ=\$(cat "\$TRIGGER")
# Remove the trigger IMMEDIATELY: a PathExists= unit re-fires whenever the service
# deactivates while the path still exists — leaving it behind on failure would loop.
rm -f "\$TRIGGER"

cd "\$DIR"
status fetching
# --force: a same-named tag may legitimately move (the release tags were re-created on GitHub).
sudo -u kegwall git fetch --tags --force origin

if [ "\$REQ" = "latest" ]; then
  TAG=\$(sudo -u kegwall git tag -l 'v*' --sort=-v:refname | grep -v -- - | head -1)
elif [[ "\$REQ" =~ ^[0-9]+\.[0-9]+\.[0-9]+\$ ]]; then
  TAG="v\$REQ"
else
  echo "kegwall-update: refusing malformed request '\$REQ'" >&2
  exit 1
fi
# Defense in depth alongside the server's zod regex: only a real, existing tag.
sudo -u kegwall git rev-parse -q --verify "refs/tags/\$TAG" >/dev/null \
  || { echo "kegwall-update: no such release tag \$TAG" >&2; exit 1; }

PREV=\$(sudo -u kegwall git rev-parse HEAD)
echo "kegwall-update: updating \$PREV -> \$TAG"

rollback() {
  echo "kegwall-update: FAILED — rolling back to \$PREV" >&2
  status "failed: rolled back to the previous version — see journalctl -u kegwall-update"
  sudo -u kegwall git checkout --force "\$PREV" || true
  sudo -u kegwall npm ci || sudo -u kegwall npm ci --omit=optional || true
  sudo -u kegwall npm run build || true
  systemctl restart kegwall || true
  if [ "\$(cat /etc/kegwall/display-mode 2>/dev/null || true)" = native ]; then
    systemctl restart --no-block kegwall-wall.service || true
  fi
}
trap rollback ERR

# --force handles any dirty tree. NEVER 'git clean' here: \$DIR/data (the SQLite
# database and label images) lives INSIDE the checkout and clean -fd would delete it.
sudo -u kegwall git checkout --force "\$TAG"
status installing
sudo -u kegwall npm ci || sudo -u kegwall npm ci --omit=optional
status building
sudo -u kegwall npm run build
native_refresh() (
  # Download the installer assets from the official release tag into a root-owned
  # staging directory. Never execute code from the service user's mutable checkout.
  set -e
  stage=\$(mktemp -d)
  trap 'rm -rf -- "\$stage"' EXIT
  while IFS= read -r asset; do
    [ -n "\$asset" ] || continue
    install -d -m 755 "\$stage/\$(dirname "\$asset")"
    curl --fail --silent --show-error --location --proto '=https' --retry 2 \
      "https://raw.githubusercontent.com/dlommm/Kegwall/\$TAG/\$asset" -o "\$stage/\$asset"
  done <<'NATIVE_ASSETS'
scripts/native-wall-setup.sh
deploy/debian/kegwall-wall.service
deploy/debian/native-wall-launch.sh
deploy/debian/cog/install.sh
deploy/debian/cog/cog-0.18.4-kegwall.patch
deploy/debian/native-display/check-camera.sh
deploy/debian/native-display/install.sh
deploy/debian/native-display/agent.py
deploy/debian/native-display/backlight.py
deploy/debian/native-display/kegwall-backlight.service
deploy/debian/native-display/kegwall-backlight.socket
deploy/debian/native-display/kegwall-native-display.service
NATIVE_ASSETS
  bash "\$stage/scripts/native-wall-setup.sh" --dir "\$stage" --port "$PORT"
)
status restarting
systemctl restart kegwall
for attempt in \$(seq 1 30); do
  if curl --noproxy "*" --connect-timeout 2 --max-time 3 -fsS http://127.0.0.1:$PORT/api/health >/dev/null; then break; fi
  sleep 1
done
curl --noproxy "*" --connect-timeout 2 --max-time 3 -fsS http://127.0.0.1:$PORT/api/health >/dev/null
if [ "\$(cat /etc/kegwall/display-mode 2>/dev/null || true)" = native ] &&
   sudo -u kegwall git cat-file -e "\$TAG:deploy/debian/kegwall-wall.service"; then
  if [ ! -s /etc/kegwall/native-wall.env ] ||
     ! sudo -u kegwall git diff --quiet "\$PREV" "\$TAG" -- scripts/native-wall-setup.sh \
       deploy/debian/cog deploy/debian/native-display deploy/debian/kegwall-wall.service \
       deploy/debian/native-wall-launch.sh; then
    status "configuring native display"
    native_refresh
  else
    systemctl restart --no-block kegwall-wall.service
  fi
fi
trap - ERR
rm -f "\$STATUS"
echo "kegwall-update: done — now on \$TAG"
UPDATER
chmod +x /usr/local/bin/kegwall-update.sh

cat > /etc/systemd/system/kegwall-update.service <<UNIT
[Unit]
Description=Kegwall self-update (fired by kegwall-update.path)

[Service]
Type=oneshot
ExecStart=/usr/local/bin/kegwall-update.sh
UNIT

cat > /etc/systemd/system/kegwall-update.path <<UNIT
[Unit]
Description=Watch for Kegwall update requests from the admin UI

[Path]
PathExists=$DIR/data/update-requested
Unit=kegwall-update.service

[Install]
WantedBy=multi-user.target
UNIT

# --- OS update + reboot triggers (admin UI → root, same pattern as the updater) ----
cat > /usr/local/bin/kegwall-os-update.sh <<OSUPDATER
#!/usr/bin/env bash
# OS (apt) update — fired by kegwall-os-update.path when the admin UI writes
# DATA_DIR/os-update-requested. Trigger CONTENT carries the auto-reboot decision
# ('run' or 'run-reboot') because this root script can't read app settings.
set -euo pipefail
DIR="$DIR"
TRIGGER="\$DIR/data/os-update-requested"

[ -f "\$TRIGGER" ] || exit 0
REQ=\$(cat "\$TRIGGER")
rm -f "\$TRIGGER" # loop guard FIRST — see kegwall-update.sh
case "\$REQ" in run|run-reboot) ;; *) echo "kegwall-os-update: refusing malformed request '\$REQ'" >&2; exit 1 ;; esac

export DEBIAN_FRONTEND=noninteractive
apt-get update
# Waits out unattended-upgrades' lock instead of failing on contention.
apt-get -o DPkg::Lock::Timeout=600 full-upgrade -y
if [ -f /var/run/reboot-required ] && [ "\$REQ" = "run-reboot" ]; then
  echo "kegwall-os-update: reboot required — rebooting now (auto-reboot on)"
  systemctl reboot
fi
# Otherwise /var/run/reboot-required stays and the admin dashboard shows the banner.
echo "kegwall-os-update: done"
OSUPDATER
chmod +x /usr/local/bin/kegwall-os-update.sh

cat > /etc/systemd/system/kegwall-os-update.service <<UNIT
[Unit]
Description=Kegwall OS update (fired by kegwall-os-update.path)

[Service]
Type=oneshot
ExecStart=/usr/local/bin/kegwall-os-update.sh
UNIT

cat > /etc/systemd/system/kegwall-os-update.path <<UNIT
[Unit]
Description=Watch for OS update requests from the Kegwall admin UI

[Path]
PathExists=$DIR/data/os-update-requested
Unit=kegwall-os-update.service

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/kegwall-reboot.sh <<REBOOTER
#!/usr/bin/env bash
# UI-requested reboot — fired by kegwall-reboot.path. Own trigger + unit pair on
# purpose (no content multiplexing with the OS updater).
set -euo pipefail
DIR="$DIR"
TRIGGER="\$DIR/data/reboot-requested"

[ -f "\$TRIGGER" ] || exit 0
REQ=\$(cat "\$TRIGGER")
rm -f "\$TRIGGER" # loop guard FIRST
[ "\$REQ" = "reboot" ] || { echo "kegwall-reboot: refusing malformed request '\$REQ'" >&2; exit 1; }
shutdown -r +0 "Kegwall admin requested a reboot"
REBOOTER
chmod +x /usr/local/bin/kegwall-reboot.sh

cat > /etc/systemd/system/kegwall-reboot.service <<UNIT
[Unit]
Description=Kegwall UI-requested reboot (fired by kegwall-reboot.path)

[Service]
Type=oneshot
ExecStart=/usr/local/bin/kegwall-reboot.sh
UNIT

cat > /etc/systemd/system/kegwall-reboot.path <<UNIT
[Unit]
Description=Watch for reboot requests from the Kegwall admin UI

[Path]
PathExists=$DIR/data/reboot-requested
Unit=kegwall-reboot.service

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/kegwall-kiosk-restart.sh <<KIOSKRESTART
#!/usr/bin/env bash
# Kiosk display restart — fired by kegwall-kiosk-restart.path when the admin UI's
# "Restart kiosk display" button writes the trigger. Recovery lever for a wedged
# display; harmless no-op when no display mode is installed. Works for BOTH display
# clients: kegwall-wall (native cog/WPE) and kegwall-kiosk (chromium). Restarts
# whichever is currently active; falls back to the display-mode marker.
set -euo pipefail
DIR="$DIR"
TRIGGER="\$DIR/data/kiosk-restart-requested"

[ -f "\$TRIGGER" ] || exit 0
REQ=\$(cat "\$TRIGGER")
rm -f "\$TRIGGER" # loop guard FIRST — see kegwall-update.sh
[ "\$REQ" = "restart" ] || { echo "kegwall-kiosk-restart: refusing malformed request '\$REQ'" >&2; exit 1; }
UNIT=""
for u in kegwall-wall kegwall-kiosk; do
  systemctl is-active --quiet "\$u" && { UNIT="\$u"; break; }
done
if [ -z "\$UNIT" ]; then
  case "\$(cat /etc/kegwall/display-mode 2>/dev/null || true)" in
    native)   UNIT=kegwall-wall ;;
    chromium) UNIT=kegwall-kiosk ;;
  esac
fi
if [ -n "\$UNIT" ] && systemctl cat "\$UNIT.service" >/dev/null 2>&1; then
  systemctl restart "\$UNIT"
  echo "kegwall-kiosk-restart: restarted \$UNIT"
else
  echo "kegwall-kiosk-restart: no display unit installed — nothing to do"
fi
KIOSKRESTART
chmod +x /usr/local/bin/kegwall-kiosk-restart.sh

cat > /etc/systemd/system/kegwall-kiosk-restart.service <<UNIT
[Unit]
Description=Kegwall kiosk display restart (fired by kegwall-kiosk-restart.path)

[Service]
Type=oneshot
ExecStart=/usr/local/bin/kegwall-kiosk-restart.sh
UNIT

cat > /etc/systemd/system/kegwall-kiosk-restart.path <<UNIT
[Unit]
Description=Watch for kiosk display restart requests from the Kegwall admin UI

[Path]
PathExists=$DIR/data/kiosk-restart-requested
Unit=kegwall-kiosk-restart.service

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now kegwall kegwall-update.path kegwall-os-update.path kegwall-reboot.path kegwall-kiosk-restart.path
systemctl restart kegwall

if [ "$OS_UPDATES" = auto ]; then
  echo "==> Enabling unattended-upgrades"
  apt-get install -y -qq unattended-upgrades
  cat > /etc/apt/apt.conf.d/20auto-upgrades <<CONF
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
  cat > /etc/apt/apt.conf.d/52kegwall-unattended <<CONF
Unattended-Upgrade::Automatic-Reboot "$([ "$AUTO_REBOOT" -eq 1 ] && echo true || echo false)";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
CONF
fi

if [ "$KIOSK" -eq 1 ] && [ "$NATIVE_WALL" -eq 1 ]; then
  echo "==> Kiosk mode: NATIVE wall client (cog / WPE WebKit) — lighter than chromium"
  # Renders the same web wall in WPE via cog+cage — arch-agnostic (Pi arm64 + amd64 mini-PC).
  # Delegates the deps + service + marker to its own script.
  bash "$DIR/scripts/native-wall-setup.sh" --dir "$DIR" --port "$PORT"
elif [ "$KIOSK" -eq 1 ]; then
  echo "==> Kiosk mode: this screen boots into the tap wall (chromium)"
  # --force: the kiosk answer above IS the consent to own the screen. The wizard
  # creates the 'main' wall on first visit; until then chromium shows the app's
  # not-found page, which resolves itself once the wall exists.
  bash "$DIR/scripts/pi-tablet-setup.sh" --local --force "http://localhost:$PORT/wall/main" || \
    echo "!! Kiosk setup failed — the server itself is fine; re-run scripts/pi-tablet-setup.sh later."
fi

echo
echo "=========================================================="
echo " Kegwall installed: http://$(hostname -I | awk '{print $1}'):$PORT"
echo " Version: $TAG   Data: $DIR/data"
echo " First browser visit creates the admin account, then a"
echo " guided setup walks you through the rest (wall, updates,"
echo " and every URL for this Pi)."
[ "$KIOSK" -eq 1 ] && echo " Kiosk mode ($([ "$NATIVE_WALL" -eq 1 ] && echo 'native cog/WPE' || echo 'chromium')): the wall appears on this screen after reboot."
echo "=========================================================="
