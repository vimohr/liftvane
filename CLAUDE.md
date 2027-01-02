# Liftvane: notes for Claude Code sessions

Local-first strength-training app (Ionic React 9, SQLite on device) with an optional AI coach over
OpenRouter. It ships as an installable web app (the way to install it on an iPhone, without Xcode)
and as Capacitor 8 native apps. Product brief: `IDEA.md`. Overview, decisions and setup: `README.md`.

## Commands

- `npm run check`: typecheck, lint and unit tests (also the pre-commit hook, `scripts/pre-commit.sh`;
  install it with `ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit`).
- `npm run dev` / `npm run build`: development server and production bundle. One bundle serves the web
  app (sql.js + IndexedDB) and the native apps.
- `npm run e2e`: Playwright tests of the built app in Chromium (Pixel 7) and WebKit (iPhone 15): workout
  flow, coach flow with OpenRouter mocked, and the web app (offline, update, two windows).
- `npm run test:live`: opt-in test against real free OpenRouter models (see below).
- `npm run cap:sync`, `npm run android:apk`, `npx cap open ios`.

## Conventions requested by the user

- Tests live in `tests/`, mirroring `src/`, one `test_<module>.ts` per module.
- Conventional commits with lowercase subjects. In this repo, end every commit with
  `Co-Authored-By: Vinicius Mohr <vinicius.mohr1618@gmail.com>` and a `Co-Authored-By: Claude` trailer.
- Only catch exceptions you can handle; never swallow them. Comments explain why, not how.
- Prose (docs, UI text, messages) is concise and technical, and never uses em dashes.

## AI testing must cost nothing

- Only `openrouter/free` or model ids ending in `:free`. The account has $0 prepaid credits, so paid
  models fail with 402 instead of charging; never suggest buying credits for testing.
- The live test reads `OPENROUTER_API_KEY` from the environment or the git-ignored `.env.local`,
  uses about 5 requests per run (free tier: 50 per day), checks that credit usage is unchanged and
  writes a transcript to `test-results/live-coach.md`. Never print or commit the key.

## Architecture rules

- `src/training` is pure (no DB, no AI). `db` may use `training`; `agent` uses `db` and
  `services`; the UI may use everything.
- The AI never writes directly: `propose_*` tools create proposals behind a deterministic gate
  (active program only, bounds, at most 15 % load change); `acceptProposal` applies them and
  refuses stale ones. `add_coach_note` is the only auto-applied write.
- Loads are stored in kg; the engine and the UI work in the user's display unit.
- Repository functions take a `SqlExecutor`; `Database` serializes access and nested
  transactions join the outer one. Never call the outer `Database` inside a transaction callback.
- History holds only performed sets: after `finishWorkout`, every set is done and every exercise has a
  set. Change finished workouts through `saveWorkoutEdit`, which keeps this in one transaction.

## Backups

- Create and restore backups through `services/backupReminder.ts` (`saveBackup`, `restoreSavedBackup`);
  they record the time that the reminder uses. A closed share sheet does not count as a backup.
- The reminder counts calendar days and stays quiet during a workout or when no workout was finished
  since the last backup.
- `parseBackup` refuses files with an older `schemaVersion`. The first new migration must also make
  it read older backups, or users cannot restore the files they saved.

## Web app rules

- `.github/workflows/pages.yml` publishes `dist/` to GitHub Pages, under a sub-path. Keep asset paths
  relative (`base: './'`) and routes in the hash; do not add a `<base>` tag.
- Other apps can share the origin (`vimohr.github.io`), so the manifest `id`, storage keys, database
  and lock names must contain `liftvane`.
- Each save writes the whole sql.js image, so only one window may have the database open
  (`services/instanceLock.ts`); the newest window wins and older ones save, close and say so.
- The service worker (`services/serviceWorker.ts`) runs in production web builds only. A new version
  waits for the user; the prompt stays hidden during a workout.
- On iOS an installed web app has storage separate from Safari. There is no install prompt event, no
  vibration and no scheduled notification, so the rest timer holds a screen wake lock instead.
- `interactive-widget=resizes-content` in the viewport makes Chrome on Android shrink the layout above
  the keyboard; the native WebView behaves the same with and without it.

## Native SQLite plugin constraints

- Android splits migration scripts on ";\n" and strips `--` comments per line: end every statement
  with a semicolon and a newline, and keep `--` out of string literals.
- iOS joins lines before splitting when a script contains `DELETE FROM`; such scripts must not
  contain `--` comments. `tests/db/migrations/test_index.ts` replays migrations like Android.

## Status

- Verified: unit and integration tests, browser e2e (Chromium and WebKit phone profiles), live free-model
  test, and the Android debug APK on an Android 16 emulator (Pixel 7 AVD, WebView 133): workout and
  mocked coach flows, data and API key across force-stop and reboot, offline banner, rest
  notification in the background, safe areas in portrait and landscape with a cutout, keyboard in
  the logger and chat, dark mode, CORS from the WebView origin.
- Verified on the iOS 27.0 simulator (iPhone 18 Pro): the same flows and checks, except airplane
  mode, which the simulator cannot toggle without taking the Mac offline.
- Verified for the web app in Chrome 133 on the same emulator: install from the app's button, start
  from the home screen without a server, data across force-stop, update after a restart, keyboard.
- Not yet verified: physical devices, the web app in Safari on an iPhone (only Playwright's WebKit),
  and Android WebView 140+ (SystemBars then passes insets through instead of padding the decor
  view).

## Keyboard and safe areas

- WebKit does not scroll a focused field back into view when the keyboard shrinks the web view,
  and Chrome can stop a few pixels short; `useRevealFocusedField` re-checks after each shrink.
- Ionic's toolbars, items and tab bar pad themselves for side insets. `theme.css` insets every
  `ion-content` once and zeroes the side insets inside it; custom footers add them explicitly.

## Android rest notifications

- Android 14+ denies exact alarms by default. Rest notifications are scheduled exact only when the
  user allowed them (Settings > Precise rest alerts); otherwise `isExactNotification: false`,
  because the plugin would open the system settings on every `schedule()` call. Inexact alarms
  arrive up to about 75 % of the rest late.
- A rest that runs out cancels its pending notification only while the app is active
  (`cancelRestNotificationIfActive`); JS timers keep running in the background.

## Testing on the Apple Silicon Mac

Toolchain on this Mac: `brew install openjdk@21` (keg-only) and
`brew install --cask android-commandlinetools`, then:

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "emulator" \
  "system-images;android-36;google_apis;arm64-v8a"
avdmanager create avd -n liftvane -k "system-images;android-36;google_apis;arm64-v8a" -d pixel_7
```

iOS also needs Xcode selected and licensed
(`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer && sudo xcodebuild -license accept`)
and a simulator runtime (`xcodebuild -downloadPlatform iOS`; right after the first-launch setup it
reported "No downloadable was found" for about an hour, then worked unchanged; retry before digging).

Plan:

1. Baseline: `npm ci && npm run check && npm run e2e`.
2. iOS: `npm run cap:sync`, then build for the simulator with `xcodebuild -project ios/App/App.xcodeproj
-scheme App -sdk iphonesimulator -derivedDataPath ios/DerivedData -scmProvider system build`, install with
   `xcrun simctl install booted ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app`, launch
   `io.github.vimohr.liftvane`, take screenshots with `xcrun simctl io booted screenshot`. Drive the
   WebView through Appium's XCUITest driver (WEBVIEW context); debug builds are inspectable.
3. Android: `npm run android:apk`, `emulator -avd liftvane -no-window -no-audio &`,
   `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`, start the app, then drive the
   WebView with Playwright's Android API: `const [device] = await _android.devices()`,
   `const page = await (await device.webView({ pkg: 'io.github.vimohr.liftvane' })).page()`, and
   reuse the flows of `scripts/e2e/smoke.mjs`. `chromium.connectOverCDP` fails on Android WebView
   (`Browser.setDownloadBehavior` is unsupported).
4. Check on both: data survives force-stop and relaunch, the API key survives a restart
   (Keychain/Keystore), the offline banner in airplane mode, the rest-timer notification in the
   background, safe areas (edge-to-edge on Android) and keyboard handling in the logger and chat.

Web app in the emulator's Chrome: serve `dist/`, `adb reverse tcp:4173 tcp:4173` and open
`http://localhost:4173/`. On localhost Chrome adds a shortcut instead of a WebAPK. Skip its first-run
screens with `chrome --disable-fre` in `/data/local/tmp/chrome-command-line` plus
`adb shell am set-debug-app --persistent com.android.chrome`; drive it with `connectOverCDP` through
`adb forward tcp:9333 localabstract:chrome_devtools_remote`.

Emulator pitfalls:

- WebView GPU rasterization draws stale tiles on the macOS emulator (with host and SwiftShader GPU).
  Use software raster for visual checks:
  `adb shell "echo '_ --disable-gpu-rasterization' > /data/local/tmp/webview-command-line"`.
- Playwright emulates `prefers-color-scheme: light`; call `page.emulateMedia({ colorScheme: null })`
  before checking dark mode.
- Bring the app to the front before driving it; Playwright's actionability checks wait for
  animation frames, which a background WebView never renders.
- Native dialogs (notification permission, system settings) need `adb shell uiautomator dump` and
  `adb shell input tap`; tap inputs with `input tap` too, so the soft keyboard opens as for a user.
- Airplane mode: `adb shell cmd connectivity airplane-mode enable`. Exact alarms for a test:
  `adb shell appops set io.github.vimohr.liftvane SCHEDULE_EXACT_ALARM allow`.

Simulator pitfalls:

- Without `-scmProvider system`, SwiftPM asks the login keychain for github.com credentials and
  macOS shows a password prompt for each package; the packages are public, so Deny is safe.
- Appium's async scripts time out after 0 ms unless `setTimeout({ script })` is set, and
  `document.body.innerText` misses Ionic toasts, which render in shadow DOM.
- `xcrun simctl io <udid> screenshot` omits the Dynamic Island unless `--mask=black` is passed.
- `getDeliveredNotifications()` from the WebView confirms that a background notification fired.
