#!/usr/bin/env bash
# Stage a pinned Cog with supported distro WPE libraries. Print the validated prefix.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
. /etc/os-release
[[ ${ID:-} == debian && ${VERSION_CODENAME:-} == trixie ]] || {
  echo "Patched Cog is currently packaged for Debian 13 (trixie)." >&2
  exit 1
}
version=0.18.4
checksum=31d7079db2eeed790899d2f1f824dd6a54bf30d072d196d737be572f105d99b1
patchfile="$here/cog-$version-kegwall.patch"
wpe=$(dpkg-query -W -f='${Version}' libwpewebkit-2.0-1)
revision=$(sha256sum "$patchfile" | cut -c1-12)
prefix="/opt/kegwall-cog/releases/$version-$wpe-$revision"
verify() {
  local launcher="$1"
  [[ -x "$launcher/bin/cog" ]] &&
    LD_LIBRARY_PATH="$launcher/lib" ldd "$launcher/bin/cog" | awk -v lib="$launcher/lib/" '
      /not found/ { missing=1 }
      /libcogcore/ && index($0, lib) { private_core=1 }
      END { exit missing || !private_core }
    ' && LD_LIBRARY_PATH="$launcher/lib" "$launcher/bin/cog" --version >&2
}
if verify "$prefix"; then
  printf '%s\n' "$prefix"
  exit
fi

apt-get install -y -qq build-essential meson ninja-build pkg-config patch \
  libwpewebkit-2.0-dev libwpebackend-fdo-1.0-dev libcairo2-dev libdrm-dev \
  libepoxy-dev libgbm-dev libinput-dev libwayland-dev wayland-protocols >&2

# Installing the matching development package can also refresh its runtime.
wpe=$(dpkg-query -W -f='${Version}' libwpewebkit-2.0-1)
prefix="/opt/kegwall-cog/releases/$version-$wpe-$revision"
if verify "$prefix"; then
  printf '%s\n' "$prefix"
  exit
fi

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
chmod 755 "$work"
curl --fail --silent --show-error --location --proto '=https' \
  "https://deb.debian.org/debian/pool/main/c/cog/cog_${version}.orig.tar.xz" -o "$work/cog.tar.xz"
printf '%s  %s\n' "$checksum" "$work/cog.tar.xz" | sha256sum --check >&2
chmod 644 "$work/cog.tar.xz"
install -d -o nobody -g nogroup "$work/build"
(
  cd "$work/build"
  runuser -u nobody -- tar -xf "$work/cog.tar.xz"
  cd "cog-$version"
  runuser -u nobody -- patch -p1 --fuzz=0 < "$patchfile"
  runuser -u nobody -- meson setup build --prefix="$prefix" --libdir=lib \
    --buildtype=release -Dwpe_api=2.0 -Dplatforms=wayland,headless \
    -Ddocumentation=false -Dmanpages=false
  runuser -u nobody -- meson compile -C build
  runuser -u nobody -- meson install -C build --no-rebuild --destdir "$work/build/stage"
) >&2
verify "$work/build/stage$prefix"
install -d -m 755 "$(dirname "$prefix")"
staged=$(mktemp -d "$(dirname "$prefix")/.stage.XXXXXX")
cp -a "$work/build/stage$prefix/." "$staged/"
chown -Rh root:root "$staged"
chmod -R a+rX "$staged"
chmod 755 "$staged"
if [[ -e "$prefix" ]]; then mv -T "$prefix" "$prefix.replaced.$(date +%s)"; fi
mv -T "$staged" "$prefix"
verify "$prefix"
printf '%s\n' "$prefix"
