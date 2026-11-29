#!/usr/bin/env bash
# Debian native kiosk installation and upgrades. See docs/install/native-wall.md.
set -euo pipefail
DIR=$(cd -- "$(dirname -- "$0")/.." && pwd)
PORT=
SLUG=
BASE_URL=
TOKEN=
URL=
GUEST_ORIGIN=
MODE=
EXPLICIT_MODE=0
FORCE=0
MIGRATE=0
ROLLBACK=0
EXPLICIT_URL=0
EXPLICIT_SLUG=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --slug) SLUG="$2"; EXPLICIT_SLUG=1; shift 2 ;;
    --base-url) BASE_URL="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --url) URL="$2"; EXPLICIT_URL=1; shift 2 ;;
    --guest-origin) GUEST_ORIGIN="$2"; shift 2 ;;
    --wall-only) MODE=wall; EXPLICIT_MODE=1; shift ;;
    --all-in-one) MODE=kiosk; EXPLICIT_MODE=1; shift ;;
    --migrate-camera-overrides) MIGRATE=1; shift ;;
    --force) FORCE=1; shift ;;
    --rollback) ROLLBACK=1; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ $(id -u) == 0 ]] || { echo "Run with sudo." >&2; exit 1; }
install -d -m 755 /etc/kegwall /usr/local/lib/kegwall
umask 077
exec 9>/run/lock/kegwall-native-wall.lock
flock 9
unit=/etc/systemd/system/kegwall-wall.service
envfile=/etc/kegwall/native-wall.env
agent=/etc/kegwall/native-agent.json
wants=/etc/systemd/system/kegwall-wall.service.wants/kegwall-native-display.service
dropins=/etc/systemd/system/kegwall-wall.service.d
saved=/etc/kegwall/native-wall.previous
paths=("$unit" "$envfile" "$agent" "$wants" /etc/kegwall/display-mode)
camera_overrides=(90-camera-test.conf 92-gstreamer-debug.conf 93-gstreamer-registry.conf
  94-sandbox-disable.conf 95-native-camera.conf 96-camera-debug.conf 97-camera-compat.conf)
restore() {
  local snapshot="$1" name path
  systemctl stop kegwall-native-display.service kegwall-backlight.socket kegwall-backlight.service 2>/dev/null || true
  for path in "${paths[@]}"; do
    name=${path##*/}
    if [[ -e "$snapshot/$name" || -L "$snapshot/$name" ]]; then
      cp -aT "$snapshot/$name" "$path"
    else
      rm -f -- "$path"
    fi
  done
  if [[ -d "$snapshot/overrides" ]]; then
    for path in "$snapshot/overrides/"*.conf; do
      if grep -Eq 'WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS|--set-permissions=all' "$path"; then
        continue
      fi
      cp -an -- "$path" "$dropins/"
    done
  fi
  systemctl daemon-reload
  if [[ -e "$unit" ]]; then
    systemctl enable kegwall-wall.service
    systemctl restart --no-block kegwall-wall.service
  else
    systemctl disable --now kegwall-wall.service 2>/dev/null || true
    systemctl enable --now getty@tty1.service
  fi
}
if [[ "$ROLLBACK" == 1 ]]; then
  [[ -d "$saved" ]] || { echo "No previous native wall configuration was saved." >&2; exit 1; }
  restore "$saved"
  exit
fi

# Configuration is written by this root-owned installer. Parse assignments without executing them.
previous() { sed -n "s/^$1=//p" "$envfile" 2>/dev/null || true; }
PORT=${PORT:-$(previous KEGWALL_PORT)}
PORT=${PORT:-8080}
SLUG=${SLUG:-$(previous KEGWALL_WALL)}
MODE=${MODE:-$(previous KEGWALL_ROUTE)}
GUEST_ORIGIN=${GUEST_ORIGIN:-$(previous KEGWALL_GUEST_ORIGIN)}
# Preserve a legacy install's route slug, even before a config file exists.
LEGACY_URL=
if [[ ! -f "$envfile" && -f "$unit" ]]; then
  LEGACY_URL=$(sed -nE 's#^ExecStart=.*/cog "?((https?://)[^" ]+)"? *$#\1#p' "$unit" | head -1)
fi
if [[ -z "$SLUG" && "$LEGACY_URL" =~ /wall/([a-zA-Z0-9_-]+) ]]; then SLUG=${BASH_REMATCH[1]}; fi
SLUG=${SLUG:-main}
[[ "$PORT" =~ ^[1-9][0-9]{0,4}$ && "$PORT" -le 65535 && "$SLUG" =~ ^[a-zA-Z0-9_-]{1,100}$ ]] || {
  echo "Invalid native wall port or slug." >&2; exit 2;
}
LOCAL_ORIGIN="http://localhost"
if [[ "$PORT" != 80 ]]; then LOCAL_ORIGIN+=":$PORT"; fi
prior_url=$(previous KEGWALL_DISPLAY_URL)
prior_origin=$(previous KEGWALL_ORIGIN)
if [[ -z "$BASE_URL" && -z "$URL" ]]; then
  if [[ -n "$prior_origin" ]]; then
    BASE_URL="$prior_origin"
    if [[ "$BASE_URL" == http://localhost || "$BASE_URL" == http://localhost:* ]]; then
      BASE_URL="$LOCAL_ORIGIN"
    fi
    URL="$prior_url"
  elif [[ "$LEGACY_URL" =~ ^(https?://[^/]+) ]]; then
    BASE_URL=${BASH_REMATCH[1]}
    if [[ "$BASE_URL" == http://localhost || "$BASE_URL" == http://localhost:* ||
          "$BASE_URL" == http://127.0.0.1 || "$BASE_URL" == http://127.0.0.1:* ]]; then
      BASE_URL="$LOCAL_ORIGIN"
      prior_url="$LEGACY_URL"
    else
      URL="$LEGACY_URL"
    fi
  fi
fi
if [[ -n "$URL" && "$URL" =~ ^(https?://[^/]+) ]] && [[ "$EXPLICIT_URL" == 1 ]]; then
  BASE_URL=${BASH_REMATCH[1]}
fi
BASE_URL=${BASE_URL:-$LOCAL_ORIGIN}
if [[ "$EXPLICIT_URL" == 1 && "$URL" =~ ^https?://[^/]+/(wall|kiosk)/([a-zA-Z0-9_-]{1,100})([?#]|$) ]]; then
  url_mode=${BASH_REMATCH[1]}
  url_slug=${BASH_REMATCH[2]}
  if [[ "$EXPLICIT_SLUG" == 0 ]]; then SLUG="$url_slug"; fi
  if [[ "$EXPLICIT_MODE" == 0 ]]; then
    MODE=wall
    if [[ "$BASE_URL" == "$LOCAL_ORIGIN" ]]; then MODE="$url_mode"; fi
  fi
fi
if [[ -z "$MODE" ]]; then
  if [[ "$EXPLICIT_URL" == 1 || "$BASE_URL" != "$LOCAL_ORIGIN" ]]; then MODE=wall
  else MODE=kiosk
  fi
fi
if [[ "$MODE" == kiosk && "$EXPLICIT_MODE" == 0 && ! -f "$envfile" ]]; then
  . /etc/os-release
  if [[ ${VERSION_CODENAME:-} != trixie || ${ID:-} != debian ]]; then
    MODE=wall
    echo "This distribution uses the stock Cog wall. Patched capture requires Debian 13." >&2
  fi
fi
if [[ "$MODE" == kiosk && "$BASE_URL" != "$LOCAL_ORIGIN" ]]; then
  echo "All-in-one camera mode requires the local Kegwall backend." >&2
  exit 2
fi
if [[ "$EXPLICIT_URL" != 1 && ( -z "$URL" || "$BASE_URL" == "$LOCAL_ORIGIN" || "$EXPLICIT_MODE" == 1 || "$EXPLICIT_SLUG" == 1 ) ]]; then
  URL="$BASE_URL/$MODE/$SLUG"
  if [[ "$prior_url" == *'?'* && ( "$BASE_URL" == "$LOCAL_ORIGIN" || "$BASE_URL" == "$prior_origin" ) ]]; then
    URL+="?${prior_url#*'?'}"
  fi
fi
if [[ "$MODE" == kiosk && "${URL%%[?#]*}" != "$BASE_URL/kiosk/$SLUG" ]]; then
  echo "The camera route must match the configured kiosk slug." >&2
  exit 2
fi
if ! command -v python3 >/dev/null; then
  apt-get update -qq
  apt-get install -y -qq python3
fi
URL=$(KEGWALL_SETUP_URL="$URL" KEGWALL_SETUP_TOKEN="$TOKEN" python3 - "$BASE_URL" "$GUEST_ORIGIN" <<'PYCONFIG'
import os
import re
import sys
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

origin = urlsplit(sys.argv[1])
display = urlsplit(os.environ["KEGWALL_SETUP_URL"])
guest = urlsplit(sys.argv[2])
if not re.fullmatch(r"https?://(?:[-a-zA-Z0-9.]+|\[[0-9a-fA-F:]+\])(?::[0-9]+)?", sys.argv[1]):
    sys.exit("Invalid display origin")
if display.scheme != origin.scheme or display.netloc != origin.netloc or display.username or display.password:
    sys.exit("Display URL must use the configured origin")
if re.search(r"""[\s"'\\]""", os.environ["KEGWALL_SETUP_URL"]) or display.fragment:
    sys.exit("Invalid display URL")
if sys.argv[2] and (
    guest.scheme != "https" or not guest.hostname or guest.hostname in ("localhost", "::1") or
    guest.hostname.endswith(".localhost") or guest.hostname.startswith("127.") or
    guest.path or guest.query or guest.fragment or guest.username or guest.password
):
    sys.exit("Provide a reachable HTTPS guest origin with no path")
params = parse_qsl(display.query, keep_blank_values=True)
for key, value in (("displayToken", os.environ["KEGWALL_SETUP_TOKEN"]), ("guestOrigin", sys.argv[2])):
    if value:
        params = [(name, old) for name, old in params if name != key]
        params.append((key, value))
print(urlunsplit((display.scheme, display.netloc, display.path, urlencode(params), "")))
PYCONFIG
)

if [[ -d "$dropins" ]] && compgen -G "$dropins/*.conf" >/dev/null; then
  for path in "$dropins/"*.conf; do
    if grep -Eq '(^\s*ExecStart\s*=|WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS|--set-permissions=all)' "$path" &&
       [[ "$MIGRATE" != 1 || ! " ${camera_overrides[*]} " == *" ${path##*/} "* ]]; then
      echo "Review custom native wall drop-in ${path##*/} before upgrading. See native-wall.md." >&2
      exit 1
    fi
  done
fi

apt-get update -qq
apt-get install -y -qq cog cage curl ca-certificates python3
id kegwall-kiosk >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin kegwall-kiosk
usermod -aG video,render,input kegwall-kiosk
COG_PREFIX=
LOCAL=0
if [[ "${URL%%[?#]*}" == "$LOCAL_ORIGIN/$MODE/$SLUG" ]]; then
  LOCAL=1
fi
if [[ "$MODE" == kiosk ]]; then
  apt-get install -y -qq gstreamer1.0-tools gstreamer1.0-plugins-base \
    gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-gl gstreamer1.0-plugins-base-apps
  bash "$DIR/deploy/debian/native-display/check-camera.sh"
  COG_PREFIX=$(bash "$DIR/deploy/debian/cog/install.sh")
fi

for DM in lightdm gdm3 sddm; do
  if systemctl is-enabled "$DM" >/dev/null 2>&1; then
    if [[ "$FORCE" != 1 ]]; then
      read -rp "Disable $DM so Cage can take tty1? [y/N] " ans </dev/tty
      [[ "$ans" == [yY] ]] || exit 1
    fi
    systemctl disable --now "$DM"
  fi
done

snapshot=$(mktemp -d /etc/kegwall/native-wall.snapshot.XXXXXX)
for path in "${paths[@]}"; do
  if [[ -e "$path" || -L "$path" ]]; then cp -a -- "$path" "$snapshot/"; fi
done
set -E
trap 'trap - ERR; restore "$snapshot"; exit 1' ERR
install -m 755 "$DIR/deploy/debian/native-wall-launch.sh" /usr/local/lib/kegwall/native-wall-launch.sh
install -m 644 "$DIR/deploy/debian/kegwall-wall.service" "$unit"
temporary=$(mktemp /etc/kegwall/native-wall.XXXXXX)
cat > "$temporary" <<CONF
KEGWALL_PORT=$PORT
KEGWALL_WALL=$SLUG
KEGWALL_ROUTE=$MODE
KEGWALL_ORIGIN=$BASE_URL
KEGWALL_GUEST_ORIGIN=$GUEST_ORIGIN
KEGWALL_COG_PREFIX=$COG_PREFIX
KEGWALL_DISPLAY_URL=$URL
CONF
mv -T "$temporary" "$envfile"
if [[ "$LOCAL" == 1 ]] && id kegwall >/dev/null 2>&1; then
  bash "$DIR/deploy/debian/native-display/install.sh" "$SLUG" "$MODE" "$PORT"
  install -d -m 755 "$(dirname "$wants")"
  ln -sfn /etc/systemd/system/kegwall-native-display.service "$wants"
else
  rm -f -- "$wants"
  systemctl stop kegwall-native-display.service kegwall-backlight.socket kegwall-backlight.service 2>/dev/null || true
fi
if [[ "$MIGRATE" == 1 && -d "$dropins" ]]; then
  install -d -m 700 "$snapshot/overrides"
  for name in "${camera_overrides[@]}"; do
    if [[ -f "$dropins/$name" ]]; then mv -- "$dropins/$name" "$snapshot/overrides/"; fi
  done
  # The prototype service installs a competing sysfs writer.
  systemctl disable --now kegwall-display-agent.service 2>/dev/null || true
fi
printf 'native\n' > /etc/kegwall/display-mode
chmod 644 /etc/kegwall/display-mode
systemctl daemon-reload
systemctl disable --now kegwall-kiosk.service getty@tty1.service 2>/dev/null || true
systemctl enable kegwall-wall.service
systemctl restart kegwall-wall.service
sleep 2
systemctl is-active --quiet kegwall-wall.service
if [[ -L "$wants" ]]; then
  systemctl is-active --quiet kegwall-native-display.service
fi
trap - ERR
if [[ -d "$saved" ]]; then mv -T "$saved" "$saved.$(date +%s).$$"; fi
mv -T "$snapshot" "$saved"
echo "Native display configured for /$MODE/$SLUG. Check journalctl -u kegwall-wall."
