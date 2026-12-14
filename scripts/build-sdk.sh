#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
	echo "Usage: $0 <OpenWrt version> <target/subtarget> <ipk|apk>" >&2
	exit 2
fi

VERSION="$1"
TARGET="$2"
FORMAT="$3"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PACKAGE="luci-app-sidestore-loopback"
I18N_PACKAGE="luci-i18n-sidestore-loopback-zh-cn"
WORKDIR="${SDK_WORKDIR:-$ROOT/.sdk-work/$FORMAT}"
BASE="https://downloads.openwrt.org/releases/$VERSION/targets/$TARGET"

mkdir -p "$WORKDIR" "$ROOT/artifacts/$FORMAT"
curl -fsSL --retry 3 "$BASE/" -o "$WORKDIR/listing.html"
SDK_FILE="$(python3 - "$WORKDIR/listing.html" <<'PY'
import re, sys
text = open(sys.argv[1], encoding='utf-8').read()
matches = re.findall(r'href="(openwrt-sdk-[^"]*Linux-x86_64\.tar\.zst)"', text, re.I)
if len(matches) != 1:
    raise SystemExit('Expected exactly one Linux x86_64 SDK archive, found %d' % len(matches))
print(matches[0])
PY
)"

if [ ! -f "$WORKDIR/$SDK_FILE" ]; then
	curl -fSL --retry 3 "$BASE/$SDK_FILE" -o "$WORKDIR/$SDK_FILE"
fi
curl -fsSL --retry 3 "$BASE/sha256sums" -o "$WORKDIR/sha256sums"
EXPECTED="$(python3 - "$WORKDIR/sha256sums" "$SDK_FILE" <<'PY'
import sys
for line in open(sys.argv[1], encoding='utf-8'):
    fields = line.split()
    if len(fields) >= 2 and fields[-1].lstrip('*') == sys.argv[2]:
        print(fields[0])
        break
else:
    raise SystemExit('SDK checksum not found')
PY
)"
echo "$EXPECTED  $WORKDIR/$SDK_FILE" | sha256sum -c -

SDK_DIR="$WORKDIR/${SDK_FILE%.tar.zst}"
if [ ! -d "$SDK_DIR" ]; then
	tar --zstd -xf "$WORKDIR/$SDK_FILE" -C "$WORKDIR"
fi

cd "$SDK_DIR"
./scripts/feeds update base packages luci
./scripts/feeds install lua luci-base
printf '\nsrc-link sslp %s\n' "$ROOT" >> feeds.conf
./scripts/feeds update sslp
echo '--- SSLP feed index ---'
cat feeds/sslp.index
if ! rg -q "^Package: $PACKAGE$" feeds/sslp.index; then
	echo "The $PACKAGE feed index entry is missing" >&2
	exit 1
fi
./scripts/feeds install -a -p sslp
echo '--- SSLP feed links ---'
ls -la "package/feeds/sslp"

make defconfig
{
	echo "CONFIG_PACKAGE_$PACKAGE=m"
	echo "CONFIG_PACKAGE_$I18N_PACKAGE=m"
} >> .config
make defconfig
make -j"$(nproc)" "package/feeds/sslp/$PACKAGE/compile" V=s

rm -f "$ROOT/artifacts/$FORMAT"/*
mapfile -t OUTPUTS < <(rg --files bin/packages | rg "/($PACKAGE|$I18N_PACKAGE)[^/]*\.(ipk|apk)$")
if [ "${#OUTPUTS[@]}" -lt 2 ]; then
	echo "Expected main and zh-cn packages, found ${#OUTPUTS[@]}" >&2
	exit 1
fi
for output in "${OUTPUTS[@]}"; do
	cp -a "$output" "$ROOT/artifacts/$FORMAT/"
done

echo "Built $FORMAT packages:"
ls -lh "$ROOT/artifacts/$FORMAT"
