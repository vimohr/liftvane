# Liftvane: notes for Claude Code sessions

Local-first strength-training app (Ionic React 9 + Capacitor 8, SQLite on device) with an optional
AI coach over OpenRouter. Product brief: `IDEA.md`. Overview, decisions and setup: `README.md`.

## Commands

- `npm run check`: typecheck, lint and unit tests (also the pre-commit hook, `scripts/pre-commit.sh`;
  install it with `ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit`).
- `npm run dev` / `npm run build`: browser preview (sql.js + IndexedDB) and production bundle.
- `npm run e2e`: Playwright smoke test of the built app (workout flow, coach flow with OpenRouter mocked).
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

## Native SQLite plugin constraints

- Android splits migration scripts on ";\n" and strips `--` comments per line: end every statement
  with a semicolon and a newline, and keep `--` out of string literals.
- iOS joins lines before splitting when a script contains `DELETE FROM`; such scripts must not
  contain `--` comments. `tests/db/migrations/test_index.ts` replays migrations like Android.

## Status

- Verified: unit and integration tests, browser e2e (Chromium, phone profile), live free-model
  test, Android debug APK build. Not yet verified: running on a device, simulator or emulator.

## Next step: testing on the Apple Silicon Mac

Prerequisites: Xcode with an iOS Simulator runtime (`xcodebuild -downloadPlatform iOS`), Homebrew,
Node 22+, JDK 21, and the Android SDK with an arm64 emulator image:

```bash
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "emulator" \
  "system-images;android-36;google_apis;arm64-v8a"
avdmanager create avd -n liftvane -k "system-images;android-36;google_apis;arm64-v8a" -d pixel_7
```

Plan:

1. Baseline: `npm ci && npm run check && npm run e2e`.
2. iOS: `npm run cap:sync`, then build for the simulator with `xcodebuild -project ios/App/App.xcodeproj
-scheme App -sdk iphonesimulator -derivedDataPath ios/DerivedData build`, install with
   `xcrun simctl install booted ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app`, launch
   `io.github.vimohr.liftvane`, take screenshots with `xcrun simctl io booted screenshot`. Drive the
   WebView through Appium's XCUITest driver (WEBVIEW context); debug builds are inspectable.
3. Android: `npm run android:apk`, `emulator -avd liftvane -no-window -no-audio &`,
   `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`, start the app, then
   `adb forward tcp:9222 localabstract:webview_devtools_remote_$(adb shell pidof io.github.vimohr.liftvane)`
   and reuse the flows of `scripts/e2e/smoke.mjs` via Playwright `chromium.connectOverCDP('http://localhost:9222')`.
4. Check on both: data survives force-stop and relaunch, the API key survives a restart
   (Keychain/Keystore), the offline banner in airplane mode, the rest-timer notification in the
   background, safe areas (edge-to-edge on Android) and keyboard handling in the logger and chat.
