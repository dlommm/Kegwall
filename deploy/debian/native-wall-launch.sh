#!/usr/bin/env bash
set -euo pipefail
unset WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS
args=()
cog=/usr/bin/cog
if [[ ${KEGWALL_COG_PREFIX:-} ]]; then
  cog="$KEGWALL_COG_PREFIX/bin/cog"
  export LD_LIBRARY_PATH="$KEGWALL_COG_PREFIX/lib"
  export KEGWALL_CAMERA_SANDBOX=1
  export KEGWALL_COG_ORIGIN="$KEGWALL_ORIGIN"
  export KEGWALL_COG_CAMERA_PATH="/kiosk/$KEGWALL_WALL"
  args=(--platform=wl --enable-media=true --enable-media-stream=true --enable-webrtc=true
    --enable-mock-capture-devices=false --media-playback-requires-user-gesture=false
    --media-playback-allows-inline=true)
fi
export COG_URL="$KEGWALL_DISPLAY_URL"
unset KEGWALL_DISPLAY_URL
exec /usr/bin/cage -d -- "$cog" "${args[@]}"
