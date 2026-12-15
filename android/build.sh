#!/usr/bin/env bash
# Build Buffy Clipboard APK without Gradle.
# Needs: JDK 17, Android SDK build-tools 35.0.0, platform android-35.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ANDROID_HOME="${ANDROID_HOME:-/tmp/android/sdk}"
JAVA_HOME="${JAVA_HOME:-/tmp/jdk}"
BT="$ANDROID_HOME/build-tools/35.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-35/android.jar"
VERSION_NAME="1.0.0"
VERSION_CODE="1"

PROPS="$HERE/keystore/keystore.properties"
KEYSTORE="$HERE/keystore/buffy-clipboard-release.jks"
KS_ALIAS="buffy-clipboard"
STORE_PASS=""
KEY_PASS=""
if [ -f "$PROPS" ]; then
  STORE_PASS="$(grep '^storePassword=' "$PROPS" | cut -d= -f2-)"
  KEY_PASS="$(grep '^keyPassword=' "$PROPS" | cut -d= -f2-)"
  KS_ALIAS="$(grep '^keyAlias=' "$PROPS" | cut -d= -f2-)"
fi
if [ -z "$STORE_PASS" ] || [ -z "$KEY_PASS" ]; then
  echo "Missing keystore/keystore.properties" >&2
  exit 1
fi

BUILD="$HERE/build"
rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex"
SRC="$HERE/app/src/main"
OUT="$HERE/buffy-clipboard-v${VERSION_NAME}.apk"

if [ ! -f "$SRC/java/com/buffy/clipboard/MainActivity.java" ]; then
  echo "Restoring MainActivity.java from compressed parts"
  "$HERE/restore-source.sh"
fi

echo "1/6 aapt2 compile"
"$BT/aapt2" compile --dir "$SRC/res" -o "$BUILD/res.zip"

echo "2/6 aapt2 link"
"$BT/aapt2" link -o "$BUILD/base.apk" -I "$PLATFORM" \
  --manifest "$SRC/AndroidManifest.xml" --java "$BUILD/gen" \
  --min-sdk-version 26 --target-sdk-version 35 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  "$BUILD/res.zip"

echo "3/6 javac"
"$JAVA_HOME/bin/javac" --release 11 -classpath "$PLATFORM" -d "$BUILD/classes" \
  $(find "$SRC/java" "$BUILD/gen" -name '*.java')

echo "4/6 d8"
"$BT/d8" --min-api 26 --lib "$PLATFORM" --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')

echo "5/6 add dex + align"
(cd "$BUILD/dex" && zip -q "$BUILD/base.apk" classes.dex)
"$BT/zipalign" -f 4 "$BUILD/base.apk" "$BUILD/aligned.apk"

echo "6/6 apksigner"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$STORE_PASS" --key-pass "pass:$KEY_PASS" \
  --out "$OUT" "$BUILD/aligned.apk"

"$BT/apksigner" verify --print-certs "$OUT"
echo "Built: $OUT"
ls -la "$OUT"
