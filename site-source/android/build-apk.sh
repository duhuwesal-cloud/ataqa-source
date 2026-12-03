#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ATAQA_ANDROID_TOOLS:?Set the Android SDK build-tools directory}"
: "${ATAQA_ANDROID_PLATFORM:?Set the path to android.jar}"
: "${ATAQA_ANDROID_KEYSTORE:?Set the private signing keystore path}"
: "${ATAQA_ANDROID_PASSWORD_FILE:?Set the private password file path}"

output="${1:?Give the output APK path}"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
mkdir -p "$temp/res/drawable" "$temp/classes" "$temp/dex"
cp ../src/mobile/icon-192.png "$temp/res/drawable/app_icon.png"
node bundle.mjs ../dist "$temp/assets"
"$ATAQA_ANDROID_TOOLS/aapt2" compile --dir "$temp/res" -o "$temp/resources.zip"
"$ATAQA_ANDROID_TOOLS/aapt2" link -I "$ATAQA_ANDROID_PLATFORM" \
  --manifest AndroidManifest.xml -A "$temp/assets" "$temp/resources.zip" -o "$temp/base.apk"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -encoding UTF-8 -classpath "$ATAQA_ANDROID_PLATFORM" -d "$temp/classes" src/MainActivity.java
(cd "$temp/classes" && zip -q -r "$temp/classes.jar" .)
"$ATAQA_ANDROID_TOOLS/d8" --min-api 26 --lib "$ATAQA_ANDROID_PLATFORM" \
  --output "$temp/dex" "$temp/classes.jar"
(cd "$temp/dex" && zip -q -j "$temp/base.apk" classes.dex)
"$ATAQA_ANDROID_TOOLS/zipalign" -p -f 4 "$temp/base.apk" "$temp/aligned.apk"
"$ATAQA_ANDROID_TOOLS/apksigner" sign --ks "$ATAQA_ANDROID_KEYSTORE" --ks-key-alias ataqa \
  --ks-pass "file:$ATAQA_ANDROID_PASSWORD_FILE" --out "$output" "$temp/aligned.apk"
"$ATAQA_ANDROID_TOOLS/apksigner" verify --verbose "$output"
