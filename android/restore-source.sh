#!/usr/bin/env bash
# Restore MainActivity.java from the compressed parts kept in the repo.
# gzip + base64 keeps the big Java file in small pieces (GitHub tool size limits).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HERE/app/src/main/java/com/buffy/clipboard"
cat "$DIR"/MainActivity.java.gz.b64.part* | base64 -d | gunzip > "$DIR/MainActivity.java"
echo "Restored $DIR/MainActivity.java"
