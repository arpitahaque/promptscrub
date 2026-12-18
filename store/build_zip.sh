#!/bin/sh
# Builds the Chrome Web Store upload: the extension/ folder only, no dotfiles.
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./extension/manifest.json').version")
OUT="promptscrub-v$VERSION.zip"
rm -f "$OUT"
(cd extension && zip -qr -X "../$OUT" . -x '.*' -x '*/.*')
echo "$OUT"
unzip -l "$OUT" | tail -1
