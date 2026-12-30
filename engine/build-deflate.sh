#!/bin/sh
# Run only when rebuilding the vendored codec. zig 0.14.1, upstream unmodified zlib.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 3 https://github.com/madler/zlib/releases/download/v1.3.2/zlib-1.3.2.tar.gz -o "$work/src.tgz"
echo "bb329a0a2cd0274d05519d61c667c062e06990d72e125ee2dfa8de64f0119d16  $work/src.tgz" | sha256sum -c -
tar xzf "$work/src.tgz" -C "$work"
z="$work/zlib-1.3.2"
zig cc -target wasm32-freestanding -O3 -DZ_SOLO -DNO_GZIP -ffunction-sections -nostdlib -I"$z" \
  -Wl,--no-entry -Wl,--export=encode -Wl,--export=start -Wl,--export-memory -Wl,--strip-all \
  engine/deflate.c "$z/deflate.c" "$z/adler32.c" "$z/trees.c" "$z/zutil.c" -o v5/vendor/deflate.wasm
cp "$z/LICENSE" v5/vendor/zlib.LICENSE
