# Liftvane

A local-first strength-training app for iPhone and Android, inspired by the open-source
[GymCoach](https://github.com/Yooshyasha/gymcoach) project. It runs as an installable
[web app](#web-app-iphone-and-android) or as a native app. Workouts, programs and progression logic
live on the phone; an optional AI coach answers questions about your training through
[OpenRouter](https://openrouter.ai) using your own API key. See [IDEA.md](IDEA.md) for the product brief.

Web app: <https://vimohr.github.io/liftvane/>

The app is fully usable without AI. The coach reads your data only through a small set of local
tools, and it cannot change anything without your approval.

## Features

- **Workout logger**: sets with load, reps and RIR (or RPE). A "previous" column shows the last
  session and can be tapped to copy it. Unchecked sets are pre-filled from the set above, the plan
  or the last session. Also: warm-up sets, PR badges, and a rest timer that keeps an absolute end
  time and schedules a local notification. On Android 12+ the notification is on time only after
  allowing **Settings → Precise rest alerts**; otherwise Android may deliver it late.
- **Editing finished workouts**: **Edit** on a workout in History changes its name, date, duration,
  sets and exercises. Changes are stored together on Save; records and charts follow.
- **Programs**: four templates (Upper / Lower, Full Body, Push / Pull / Legs, Beginner 5×5) plus a
  custom program editor with drag-to-reorder. Each exercise carries sets, rep range, target RIR,
  load, rest and a progression rule.
- **Deterministic training engine** (`src/training`): Epley/Brzycki e1RM, session and weekly
  volume, muscle-group set counts, frequency, weight/rep/e1RM PRs, rep maxes, strength trends and
  progression rules (double progression, linear, manual, optional deloads). Each suggestion comes
  with a plain-language reason.
- **Progression after each workout**: the finish screen lists the target changes your rules call
  for. You tick the ones to apply.
- **Progress**: e1RM trend and weekly sets per exercise, records and rep-max table, weekly sets per
  muscle, bodyweight log.
- **AI coach** (optional):
  - Streaming chat with 14 tools: 11 read-only, 2 proposal tools, and 1 auto-applied coach note.
  - Proposal cards with Accept and Reject buttons, and a view of which tools each answer used.
  - Works on OpenRouter's free models.
- **Data ownership**: JSON backup and restore with a weekly reminder (interval adjustable), delete
  coach history, delete everything. Backups never contain the API key.
- Works offline. Only the coach needs a network connection.

## Getting started

Requirements: Node.js 22 or newer. The web app needs nothing else. For the native apps, also Android
Studio (Android) or Xcode 16+ on macOS (iOS).

```bash
npm install
npm run dev        # development server at http://localhost:5173
npm run check      # typecheck + lint + unit tests (also the git pre-commit hook)
npm run build      # production web bundle in dist/
npm run e2e        # browser tests; run `npx playwright install chromium webkit` once first
```

To run the checks before every commit: `ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit`.

In the browser the app uses a sql.js database stored in IndexedDB. In Settings, **Try with sample
data** loads eight weeks of Upper / Lower training so the charts and the coach have something to work
with.

### Web app (iPhone and Android)

The production build is a progressive web app. After the first visit a service worker keeps the whole
app, including SQLite, on the phone, so it starts and logs workouts offline.

Install on an iPhone (no Xcode or App Store needed):

1. Open <https://vimohr.github.io/liftvane/> in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Start Liftvane from the home screen icon and log workouts there. The installed app does not see
   data entered in Safari; move it with **Export backup** and **Restore backup**.

Install on Android: open the address in Chrome and tap **Install** on the Today screen, or choose
**Add to Home screen** in the Chrome menu.

Differences from the native apps:

- **Data** stays in the browser storage of the installed app. Removing the app or clearing the
  website data deletes it, so save the backup that the app asks for every week (**Settings > Your
  data > Backup reminder** changes how often). The web app and the native apps keep
  separate data.
- **Rest timer**: the screen stays on during a rest. A web app cannot schedule a notification, so
  there is no alert while it is in the background.
- **API key**: kept unencrypted in the browser storage, which other pages on the same address (for
  example `https://<user>.github.io`) can read on Android and desktop. Use a key with a low credit
  limit.
- **One window**: each save replaces the whole stored database, so only the most recently opened
  window can use it. Older windows show a button to take it back.
- **Updates**: a new version downloads in the background. The app offers it between workouts, or uses
  it after a full restart. An update replaces only the app files. Workouts are in a separate database,
  which a new version migrates in one transaction; if that fails, the data stays as it was.
- **Address**: browsers tie the data to the address. Before moving the site to another domain, export
  a backup and restore it at the new address.

`dist/` is a static site with relative paths and hash routes. Any HTTPS host can serve it, also from a
sub-path. HTTPS is required for installation and offline use (localhost is exempt).
`.github/workflows/pages.yml` runs the checks, builds and publishes it to GitHub Pages on every push
to `main` that changes the app. In a fork, enable it once under **Settings → Pages → Source: GitHub
Actions**. The site contains only the app, never workout data.

`node scripts/web/generate-icons.mjs` renders the icons in `public/icons/` from the SVG sources.

### Android

```bash
npm run cap:sync           # build the web bundle and copy it into android/ and ios/
npx cap open android       # open in Android Studio, then Run
# or build and safely install from the command line:
npm run android:apk
npm run android:install -- android/app/build/outputs/apk/debug/app-debug.apk
```

The APK is in `android/app/build/outputs/apk/debug/`. The install command checks the existing app's
signing key and version before updating in place. Keep the original signing key and keep the app
installed to preserve workouts. You can also copy the APK to the phone and open it.

Android checks for compatible updates through public GitHub Releases without Google Play. Settings
has a manual check; downloads wait until the workout is finished and a backup has been saved and
verified. Signed release builds, signing continuity for an existing debug installation, release
versioning, GitHub Actions setup, and recovery safeguards are in
[Android releases](docs/android-releases.md).

### iOS

On a Mac with Xcode:

```bash
npm install && npm run cap:sync
npx cap open ios           # then choose a simulator or your device and Run
```

The iOS project uses Swift Package Manager, so no CocoaPods are needed. Before running on a
device, set your signing team in Xcode.

## AI coach setup

1. Create an OpenRouter account and an API key at <https://openrouter.ai/keys>.
2. In the app, open **Settings → AI coach**, enable it and paste the key. The native apps store it
   in the Keychain or Keystore through `@aparajita/capacitor-secure-storage`; the web app keeps it in
   the browser storage. It is never written to SQLite, logs or backups.
3. Keep **Automatic free model** (`openrouter/free`, which only routes to free models that support
   tool calling) or choose a specific model from the live catalog.
4. **Test connection** checks the key and shows today's free-request usage.

Free models allow about 20 requests per minute and 50 per day. Buying $10 of credits raises the
daily limit to 1000. One answer usually takes two or three requests, because each round of tool
calls costs one. That is why `get_exercise_report` bundles everything needed for questions like
"Should I increase my bench today?".

### What the coach can see and do

- The system prompt contains only today's date, units, effort scale, coaching style and whether a
  workout is in progress. Everything else is fetched on demand through tools, and only the data a
  question needs is sent.
- Read tools: `get_exercise_report`, `get_current_workout`, `get_current_program`,
  `get_training_summary`, `get_recent_workouts`, `get_exercise_history`, `get_personal_records`,
  `get_weekly_volume`, `get_progression_suggestion`, `search_exercises`, `get_athlete_profile`.
- `propose_program_change` and `propose_exercise_swap` only create a proposal. Before creating
  one, a deterministic gate checks:
  - the exercise is in the active program;
  - the values are within bounds;
  - the rep range is consistent;
  - load changes are at most 15 % per step;
  - something actually changes.
- Accepting a proposal applies it with ordinary code, and refuses if the program changed in the
  meantime.
- `add_coach_note` attaches a cue of at most 200 characters to an exercise. It applies immediately
  and is shown in the tool trace (Level A in IDEA.md).
- If a model cannot call tools, the coach falls back to a clearly labelled chat-only mode.

## Architecture

```text
src/
├── training/      Pure training engine (no DB, no AI): e1RM, volume, PRs, progression, trends
├── db/            SQLite access
│   ├── drivers/   capacitorSqlite (native apps), sqljs (web app + tests)
│   ├── migrations/ Versioned schema (PRAGMA user_version)
│   ├── repositories/ Typed data access per aggregate
│   ├── seed/      Built-in exercise library and program templates
│   └── backup.ts  JSON export/restore
├── services/      Glue between DB and engine (insights, workout review), secure storage, files,
│                  service worker and single-window lock of the web app
├── agent/         AI layer: provider interface, OpenRouter client, tools, proposals, agent loop
├── app/           Ionic React UI (screens, theme, routing)
├── components/    Shared UI (exercise picker, SVG charts)
├── hooks/, state/ Live queries over the DB, small Zustand stores
└── types/         Domain model and settings schema
tests/             Mirrors src/ (Vitest; files are named test_*.ts)
android/, ios/     Capacitor native projects
```

Dependency direction: `training` depends on nothing, `db` on `training`, `agent` on `db` and
`services`, and the UI on everything. The agent never runs SQL. It calls tools, which call
repositories and the engine.

## Decisions on the open questions (IDEA.md §24)

1. **Fresh repository instead of the GymCoach source tree.** GymCoach is a Next.js, Prisma and
   PostgreSQL server app. Its ideas (prescription fields, reasons attached to suggestions,
   explicit apply steps) are reused here, but no code is copied.
2. **SQLite**: `@capacitor-community/sqlite` 8 in the native apps; `sql.js` for the web app and
   tests, behind one small driver interface. All access is serialized, and transactions nest.
3. **State**: SQLite is the source of truth. A `useLiveQuery` hook re-runs queries when the
   tables they read change. Zustand holds only UI state (rest timer, connectivity, key status).
4. **Charts**: two small SVG components (line and bar) with a crosshair or tooltip and keyboard
   support, instead of a chart library.
5. **Exercise data**: a curated library of 95 exercises written for this app, so there are no
   licence questions. free-exercise-db (Unlicense text; images of unclear origin) or wger (CC-BY-SA)
   could be imported later.
6. **OpenRouter over plain fetch and SSE** rather than an SDK. The provider speaks the
   OpenAI-compatible format, so Ollama, LM Studio or another gateway can be added behind
   `AIProvider`.
7. **Chat history**: the last 12 messages (at most about 12k characters) are resent, always
   starting with a user message. Tool results are not replayed; the model fetches fresh data.
8. **Tool traces** are stored as short summaries on assistant messages and shown under each answer.
9. **Progression rules** are stored as JSON on each program exercise and validated with a Zod
   discriminated union (`double_progression`, `linear`, `manual`, with an optional deload).
   Rules store loads in kg; the engine works in the display unit.

## Testing

`npm run e2e` drives the production build in Chromium with a Pixel 7 profile and in WebKit, the engine
of Safari, with an iPhone 15 profile. It serves the build from a sub-path, as GitHub Pages does. The
flows run in parallel:

- load the sample data, log and finish a workout;
- ask the coach about the bench press with OpenRouter mocked, accept the proposed change and check
  that the program was updated;
- cache the web app, check that Chromium can install it, update to a new version, move between two
  windows, and reload with the server switched off.

`npm test` runs the unit and integration tests against a real in-memory SQLite database (sql.js):

- the training engine;
- the migrations, drivers, repositories and backup;
- the services, including the full log → progression → apply flow in kg and lb;
- the OpenRouter client with mocked streaming responses and error mapping;
- the tools, the proposal gate, and the agent loop with a scripted fake model. The agent tests
  cover tool calls, malformed arguments, the step limit, chat-only fallback, retries, and
  accepting or rejecting proposals.

## Status and next steps

The IDEA.md definition-of-done flow works end to end in the web app (verified with Chromium and
WebKit) and in the tests. Installing the web app from Chrome, starting it without a server and
keyboard handling were checked on an Android 16 emulator. The debug builds were checked there and on
the iOS 27 simulator: main flows, persistence across restarts, secure key storage, the offline
banner (Android only), rest notifications, safe areas, keyboard handling and dark mode. Still open:

- run on physical devices, including installing the web app from Safari on an iPhone;
- a real OpenRouter key has not been exercised yet (see questions in the hand-off);
- supersets, a plate calculator, CSV export, and summarization of long chat histories;
- sync/backup to iCloud or Drive, and Health integrations (IDEA.md §23).
