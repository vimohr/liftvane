#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"
variant="${1:-debug}"
if [[ "$variant" == "--help" || "$variant" == "-h" ]]; then
  printf '%s\n' 'Usage: bash scripts/android/build-apk.sh [debug|release]' \
    'Release builds require the signing environment in docs/android-releases.md.'
  exit 0
fi
if [[ "$#" -gt 1 || ( "$variant" != "debug" && "$variant" != "release" ) ]]; then
  printf '%s\n' 'Expected debug or release. See --help.' >&2
  exit 1
fi

if [[ -z "${JAVA_HOME:-}" && -d /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ]]; then
  export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
fi
if [[ -z "${ANDROID_HOME:-}" ]]; then
  export ANDROID_HOME="$(node --input-type=module -e 'import { androidSdk } from "./scripts/android/common.mjs"; process.stdout.write(androidSdk());')"
fi
if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
node --input-type=module -e '
  import { readReleaseConfig, fingerprint } from "./scripts/android/common.mjs";
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node.js 22 or newer is required.");
  readReleaseConfig();
  if (process.argv[1] === "release") {
    for (const name of ["LIFTVANE_KEYSTORE_PATH", "LIFTVANE_KEYSTORE_PASSWORD", "LIFTVANE_KEY_ALIAS", "LIFTVANE_KEY_PASSWORD"]) {
      if (!process.env[name]) throw new Error(`${name} is required. See docs/android-releases.md.`);
    }
    fingerprint(process.env.LIFTVANE_SIGNING_CERT_SHA256);
  }
' "$variant"
if [[ ! -d node_modules ]]; then
  printf '%s\n' 'Install dependencies first with npm ci.' >&2
  exit 1
fi

npm run build
./node_modules/.bin/cap sync android
if [[ "$variant" == "release" ]]; then
  (cd android && ./gradlew --no-daemon assembleRelease)
  node scripts/android/package-release.mjs android/app/build/outputs/apk/release/app-release.apk
else
  (cd android && ./gradlew --no-daemon assembleDebug)
  printf '%s\n' 'APK: android/app/build/outputs/apk/debug/app-debug.apk' \
    'Install as an update with npm run android:install -- android/app/build/outputs/apk/debug/app-debug.apk'
fi
