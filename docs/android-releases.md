# Android builds and updates

Liftvane checks the latest public GitHub Release from the repository in
`android/release.json`. It reads `update.json` on launch, reconnection, and resume, with repeat
checks limited to once every six hours in a running app. Settings has a manual check. Offline
checks never delay startup or workout logging. The app only offers a compatible update signed
with the certificate of the installed APK, and waits until the current workout is finished.

Install the first APK containing this update checker manually over the existing app. Older APKs
do not have the checker yet; subsequent published releases can be discovered inside the app.

## Keep the existing installation and signing key

An APK update preserves the app's SQLite database and secure storage when installed over the
existing app with the **same application ID and signing certificate**. Keep
`io.github.vimohr.liftvane` and the original key. Do not uninstall, clear storage, rotate keys, or
use `adb install -d` to downgrade. The build and installer scripts never uninstall or clear data.

If you already use the original debug APK, keep that machine's `~/.android/debug.keystore`.
Inspect your existing APK before the first update:

```bash
npm run android:inspect -- path/to/existing.apk
```

An ordinary release key cannot update an existing debug installation. To retain that installation,
build the release APK with its original key: debug keystores normally use alias `androiddebugkey`
and store/key password `android`. The APK can be a non-debuggable release build signed with the
original certificate. Back up that keystore securely; do not let another machine generate a
replacement. For a new public app with no existing installation, use a dedicated release key.
Changing a deployed key requires a separate, explicit data migration plan.

Before downloading an update, the app saves a complete JSON backup in private **data** storage,
reads it back to verify it, and refuses the download if saving fails. An in-place installation
keeps these files. **Settings → Your data → Export backup** saves a separate copy outside the
app. Private backups cannot survive uninstalling, clearing app storage, or loss of the phone.

Before a future schema upgrade, a snapshot records the old database schema and all existing rows.
If that snapshot cannot be saved and verified, the upgrade stops before changing data. All pending
migrations and their version changes run in one transaction, so failure of a later migration also
rolls back earlier ones. An older app refuses to open a newer schema. On a startup failure,
**Export recovery backup** makes the most recent saved file available without opening the database.

A final check compares existing workout, workout-exercise, and set rows before committing the
upgrade. An upgrade that deletes or rewrites those historical rows is rejected even if its SQL
succeeds. Adding columns or rows is allowed. A future migration that intentionally changes how
history is represented needs an explicit preservation strategy and corresponding tests; it must
not bypass the guard to discard history.

Files remain under the app's `files/recovery/` directory; update files use the normal JSON backup
format and schema files use `liftvane-database-snapshot`, including SQL schema and rows. Schema
snapshots are recovery artifacts for a repair, not files to import through the ordinary JSON
restore screen. No automatic restore guesses how to map an older schema. API keys are never in
either kind of backup. Released migrations must stay unchanged; append new migrations and test
them against populated databases.

The existing **Delete all data** confirmation also deletes these private recovery copies. Exported
files outside the app remain under your control.

## Build locally

Requirements: Node.js 22+, Java 21, and an Android SDK with platform 36 and build-tools 36.0.0.
Set `JAVA_HOME` and `ANDROID_HOME` if needed. The build script detects the Homebrew paths used on
this Mac and the usual Android Studio SDK location.

```bash
npm ci
npm run check
npm run android:apk
npm run android:install -- android/app/build/outputs/apk/debug/app-debug.apk
```

`android:install` inspects the actual APK installed on the chosen device before using `adb install -r`.
It refuses a different key, application ID, equal build code, or downgrade. If multiple devices
are connected, append the device serial. For a rebuild with the same build code during development,
plain `adb install -r` is still available, but releases must increase the code.

For a release, copy `.env.android.example` to `.env.android`, fill in the permanent keystore and
its **original** public certificate fingerprint, and load the values into your shell:

```bash
set -a
. ./.env.android
set +a
npm run android:release
```

The keystore path must be absolute. Passwords come from environment variables, not command-line
arguments or source control. The script does not generate a key. Missing signing values stop the
build; a mismatching certificate stops release packaging. Back up the keystore and passwords
outside this repository. `.env.android`, `.local/`, keystores, and APK artifacts are git-ignored.

The release files are in `artifacts/android/v<VERSION>/`:

- `liftvane-<VERSION>-<VERSION_CODE>.apk`: signed, non-debuggable APK.
- `update.json`: application ID, actual APK version, minimum Android SDK, certificate fingerprint,
  APK checksum and exact release filename.
- `SHA256SUMS`: APK checksum for independent verification.

Version names come from `package.json`. Integer Android build codes come from `android/release.json`.
The first new build has code 2, higher than the original APK's code 1, even though its displayed
version changes from the generated Android default `1.0` to the package version `0.1.0`.

For every subsequent release, update the package version and lockfile, then increase `versionCode`:

```bash
npm version 0.1.1 --no-git-tag-version
# Edit android/release.json: increase versionCode from 2 to 3.
npm run check
npm run android:release
```

Optionally set `LIFTVANE_PREVIOUS_MANIFEST` to a downloaded previous `update.json`; packaging then
also verifies that the new code is greater and the identity is unchanged.

## Publish through GitHub Releases

The APK and `update.json` must be accessible without authentication. The default update repository
is `vimohr/liftvane`. If source code is private, use a separate public release repository and change
`android/release.json` before building. Never embed a GitHub token in the mobile app.

The `Android release` workflow runs for version tags or an explicit dispatch with an existing tag.
Configure these repository secrets once using the **permanent original key**:

- `LIFTVANE_KEYSTORE_BASE64`: the keystore file encoded as base64.
- `LIFTVANE_KEYSTORE_PASSWORD`.
- `LIFTVANE_KEY_ALIAS`.
- `LIFTVANE_KEY_PASSWORD`.

Configure repository variable `LIFTVANE_SIGNING_CERT_SHA256` with its public fingerprint. If releases
use a different repository, also set secret `LIFTVANE_RELEASE_TOKEN` with contents write access to
that repository and create the same version tag there. Otherwise the workflow uses `GITHUB_TOKEN`.

Commit the new versions, create and push a matching tag, for example `v0.1.1`. The workflow runs the
checks, builds and inspects the APK, verifies compatibility with the previous public release, and
creates a **draft** with all three files. Review and test that APK, then publish the draft. Drafts
and prereleases are not offered to installed apps. Publishing the release makes its manifest
available at:

```text
https://github.com/vimohr/liftvane/releases/latest/download/update.json
```

You can also upload the three locally built files manually to a release with the exact tag from
the manifest. Never replace the assets of an already published version with a different build.
Mark the intended stable release as latest. Android independently validates the downloaded APK's
signature and version; the app's earlier manifest check is an additional guard. Checksums are
published for verification, and the browser download flow leaves APK signature validation to
Android's installer. The app does not install silently or request permission to install packages.

## Validation

`npm run check` includes update compatibility, offline/error behavior, backup verification, active
workout deferral, populated database migrations, full rollback of failed upgrade chains, legacy
schema snapshots, and release/install script checks. `npm run e2e` checks the browser workout and
coach flow. Emulator upgrade testing uses the old APK, logs data, installs the new APK in place,
and compares the database contents without uninstalling the app. This is a separate device check;
the unit tests do not replace it. To perform it on an emulator, install the old APK, log a marked
workout and export a backup, install the new APK with `android:install`, then export again and
compare the workout and set rows. Repeat after restarting the app, and verify that logging still
works offline.
