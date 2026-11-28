#!/bin/bash
# Builds the release tarball the Couchdogs store image downloads.
#
# The archive has one top-level folder, couchdogs-rtp-play/, holding
# package.json, electron/ and app/ (with the vendored hls.js and font). It is
# deterministic: sorted names, zero mtimes, root ownership and 0644/0755 modes,
# so the sha256 recorded in the store's Dockerfile can be reproduced.
#
# Tag the commit v<version>, create a GitHub release with this asset, then put
# the URL and the printed sha256 into apps/rtp-play/image/Dockerfile in the
# store repo.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
version=$(sed -n 's/^  "version": "\([^"]*\)",$/\1/p' "$root/package.json")
[[ -n $version ]] || { echo "release: no version in package.json" >&2; exit 1; }

out="$root/dist"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out" "$work/couchdogs-rtp-play"

cp "$root/package.json" "$root/LICENSE" "$root/README.md" "$work/couchdogs-rtp-play/"
cp -R "$root/electron" "$work/couchdogs-rtp-play/electron"
mkdir -p "$work/couchdogs-rtp-play/app"
cp "$root"/app/*.html "$root"/app/*.css "$root"/app/*.js "$work/couchdogs-rtp-play/app/"
cp -R "$root/app/vendor" "$work/couchdogs-rtp-play/app/vendor"

# The tests and fixtures are for development, not for the TV.
name="couchdogs-rtp-play-$version.tar.gz"
tar --sort=name --mtime='UTC 2020-01-01' --owner=0 --group=0 --numeric-owner \
    --mode='u+rwX,go+rX,go-w' -czf "$out/$name" -C "$work" couchdogs-rtp-play

echo "$out/$name"
sha256sum "$out/$name"
