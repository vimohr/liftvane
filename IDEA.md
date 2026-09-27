# GymCoach Mobile — IDEA.md

## 1. Project Summary

Build a **local-first mobile gym coaching app** inspired by the open-source GymCoach project, but designed to run primarily on the user's phone without requiring the user to host a separate server, PostgreSQL instance, Docker stack, or always-on computer.

The app should:

- Run on iOS and Android.
- Store workout data locally on-device.
- Work fully for workout logging even without internet.
- Include deterministic training/progression logic that does not depend on AI.
- Add an optional conversational AI coach on top.
- Use **OpenRouter** as the initial/default remote AI provider.
- Allow users to bring their own OpenRouter API key.
- Support free OpenRouter models where practical.
- Keep the AI layer modular enough to support other providers later.
- Avoid sending the user's entire workout database to an AI provider.
- Expose a small set of safe, structured "tools" that the AI can call.

The guiding architecture is:

```text
┌─────────────────────────────────────────────┐
│                 Mobile App                  │
│                                             │
│  UI                                         │
│   │                                         │
│   ├── Workout logging                       │
│   ├── Programs                              │
│   ├── Progress / analytics                  │
│   └── AI Coach chat                         │
│                                             │
│  Local SQLite database                      │
│   │                                         │
│   ├── workouts                              │
│   ├── sets                                  │
│   ├── exercises                             │
│   ├── programs                              │
│   ├── bodyweight / metrics                  │
│   └── settings                              │
│                                             │
│  Deterministic training engine              │
│   │                                         │
│   ├── progression rules                     │
│   ├── e1RM                                  │
│   ├── PR detection                          │
│   ├── volume                                │
│   ├── frequency                             │
│   └── trend calculations                    │
│                                             │
│  Agent layer                                │
│   │                                         │
│   ├── tool definitions                      │
│   ├── prompt / context builder              │
│   ├── tool-call execution loop              │
│   ├── safety / mutation approval            │
│   └── provider abstraction                  │
└─────────────────────┬───────────────────────┘
                      │ HTTPS
                      ▼
                OpenRouter API
                      │
                      ▼
               Remote LLM model
```

The app should remain useful if the user never configures AI.

---

## 2. Core Product Principle

**AI should explain and interpret training data, not own the source of truth.**

Training history, workout state, progression rules, personal records, and program structure should all be represented as ordinary application data and deterministic code.

The LLM should primarily:

- answer conversational questions;
- interpret recent performance;
- explain progression suggestions;
- summarize trends;
- help with substitutions;
- help adjust a program;
- call local tools when it needs factual workout data.

The LLM should not:

- directly access SQLite;
- construct or execute SQL;
- receive the full workout database by default;
- silently overwrite large parts of a program;
- be responsible for core arithmetic that ordinary code can perform reliably.

---

## 3. Why Local-First

The existing GymCoach-style server architecture is useful for web/self-hosting, but this project should optimize for:

> "Install the app on a phone and use it."

The user should not need:

- Docker;
- a VPS;
- a home server;
- PostgreSQL;
- a desktop computer left running;
- a hosted GymCoach instance.

The phone itself should contain:

- workout data;
- programs;
- analytics;
- progression state;
- chat history if desired;
- app settings;
- AI provider credentials stored securely.

Only AI inference should require a remote service.

---

## 4. Suggested Technology Stack

This is intentionally flexible. A coding agent may choose equivalent technologies if there is a strong reason.

### Preferred starting point

- **UI:** React + TypeScript
- **Mobile shell:** Capacitor
- **Database:** SQLite
- **State:** lightweight React state/store solution
- **Charts:** a mobile-friendly React charting library
- **Secure credential storage:** iOS Keychain / Android Keystore via Capacitor-compatible plugin
- **AI:** OpenRouter API
- **Validation:** Zod or equivalent runtime schema validation

### Alternative

A fully native Flutter or React Native implementation is also acceptable, but a Capacitor approach may maximize reuse if this project begins from an existing React/Next.js GymCoach-style codebase.

---

## 5. MVP Definition

The first usable version should focus on a small, reliable feature set.

### MVP must include

1. Exercise library
2. Workout creation
3. Workout logging
4. Sets with:
   - weight
   - reps
   - RIR
   - optional notes
5. Workout history
6. Current training program
7. Basic progression logic
8. Personal record detection
9. Estimated 1RM calculation
10. Weekly volume calculation
11. Basic progress charts
12. Local SQLite persistence
13. Offline workout logging
14. OpenRouter settings
15. AI coach chat
16. AI tool calling against local workout data
17. Confirmation before significant AI-initiated changes

### MVP does not need

- social features;
- cloud accounts;
- cloud syncing;
- coach marketplaces;
- payments;
- App Store subscriptions;
- complicated nutrition tracking;
- image/video form analysis;
- Apple Health / Health Connect;
- wearable integration;
- multi-device synchronization.

Those can come later.

---

## 6. Data Model

Start with a simple relational model.

### UserSettings

```text
id
units                // kg/lb
defaultRIRMode
openRouterModel
aiEnabled
createdAt
updatedAt
```

Do not store the OpenRouter API key in ordinary SQLite. Store it in platform secure storage.

### Exercise

```text
id
name
category
primaryMuscles
secondaryMuscles
equipment
isCustom
createdAt
updatedAt
```

### Program

```text
id
name
description
isActive
createdAt
updatedAt
```

### ProgramDay

```text
id
programId
name
sortOrder
```

### ProgramExercise

```text
id
programDayId
exerciseId
sortOrder
targetSets
minReps
maxReps
targetRIR
targetWeight
progressionRule
notes
```

### Workout

```text
id
programDayId?        // nullable for ad-hoc workout
name
startedAt
completedAt?
notes
```

### WorkoutExercise

```text
id
workoutId
exerciseId
sortOrder
notes
```

### Set

```text
id
workoutExerciseId
setNumber
weight
reps
rir?
isWarmup
completedAt
notes?
```

### BodyMetric

```text
id
type                  // bodyweight initially
value
recordedAt
```

### CoachConversation

```text
id
title
createdAt
updatedAt
```

### CoachMessage

```text
id
conversationId
role                  // user | assistant | tool
content
createdAt
```

Tool traces may either be stored separately or omitted from permanent history.

---

## 7. Deterministic Training Engine

Create a standalone module that contains calculations and progression logic.

Suggested module:

```text
src/training/
```

The AI agent may call into this module, but the module must not depend on the AI layer.

### Initial calculations

Implement:

```text
calculateEstimated1RM()
calculateSessionVolume()
calculateWeeklyVolume()
calculateExerciseFrequency()
calculateDaysSinceLastExposure()
detectRepPR()
detectWeightPR()
detectEstimated1RMPR()
getRecentPerformanceTrend()
```

### e1RM

Start with one clearly documented formula, e.g. Epley:

```text
e1RM = weight * (1 + reps / 30)
```

Later make formulas configurable if useful.

### Example progression rule

A basic double-progression rule:

```text
rep range: 6-8

If the athlete reaches the top of the rep range
for all required working sets
while meeting or exceeding the target RIR
for N consecutive exposures:

    increase load by the smallest configured increment
```

This logic should be executable without AI.

The AI can explain why the rule triggered.

---

## 8. Agent Layer

The agent layer is deliberately small.

Suggested module:

```text
src/agent/
```

Possible structure:

```text
src/agent/
  agent.ts
  prompts.ts
  tools/
    index.ts
    getCurrentWorkout.ts
    getCurrentProgram.ts
    getRecentWorkouts.ts
    getExerciseHistory.ts
    getPersonalRecords.ts
    getWeeklyVolume.ts
    getUserGoals.ts
    getProgressionSuggestion.ts
    updateWorkoutTarget.ts
    proposeProgramChange.ts
  providers/
    provider.ts
    openrouter.ts
```

---

## 9. Agent Responsibilities

The agent layer should:

1. Receive the user's natural-language message.
2. Attach a concise system prompt.
3. Expose structured tools.
4. Send the request to the configured model.
5. Detect tool calls.
6. Validate tool arguments.
7. Execute allowed tools locally.
8. Return tool results to the model.
9. Repeat until the model produces a normal response.
10. Present proposed mutations to the user for approval when necessary.

Pseudo-code:

```ts
async function runCoach(userMessage: string) {
  const messages = buildConversation(userMessage);

  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    const response = await provider.complete({
      messages,
      tools: toolSchemas,
    });

    if (!response.toolCalls?.length) {
      return response.text;
    }

    for (const call of response.toolCalls) {
      const result = await executeValidatedTool(call);

      messages.push({
        role: "tool",
        toolCallId: call.id,
        content: JSON.stringify(result),
      });
    }
  }

  throw new Error("Agent step limit exceeded");
}
```

Use an agent step limit to prevent accidental loops.

Initial recommendation:

```text
MAX_AGENT_STEPS = 6
```

---

## 10. Initial Agent Tools

Keep the first tool set small.

### Read-only tools

#### get_current_workout

Returns:

- today's/current workout;
- exercises;
- planned sets/reps/RIR;
- already completed sets.

#### get_current_program

Returns the active program and progression rules.

#### get_recent_workouts

Arguments:

```json
{
  "days": 14
}
```

Return compact summaries rather than raw database rows where possible.

#### get_exercise_history

Arguments:

```json
{
  "exerciseId": "...",
  "sessions": 6
}
```

Returns recent sessions for one exercise.

Example:

```json
{
  "exercise": "Bench Press",
  "sessions": [
    {
      "date": "2026-09-24",
      "sets": [
        {"weight": 80, "reps": 8, "rir": 2},
        {"weight": 80, "reps": 8, "rir": 2},
        {"weight": 80, "reps": 7, "rir": 1}
      ]
    }
  ]
}
```

#### get_personal_records

Arguments:

```json
{
  "exerciseId": "..."
}
```

#### get_weekly_volume

Arguments:

```json
{
  "exerciseId": "...",
  "weeks": 6
}
```

#### get_training_summary

Returns a compact summary of:

- recent frequency;
- total sets;
- key PRs;
- recent volume;
- adherence.

#### get_progression_suggestion

This should call deterministic app logic rather than ask the model to calculate progression itself.

---

## 11. Write / Mutation Tools

Start conservatively.

Examples:

```text
update_workout_target
replace_exercise
adjust_program_exercise
add_program_note
```

Every write tool should have one of two permission levels:

### Level A: low-risk automatic

Examples:

- add an AI-generated note;
- update a temporary suggested target;
- create an uncommitted draft.

### Level B: user confirmation required

Examples:

- increase working weight;
- replace an exercise;
- change rep ranges;
- change weekly frequency;
- modify the active program;
- delete anything.

The tool should return a proposed change rather than immediately applying it.

Example:

```json
{
  "proposalId": "p_123",
  "type": "update_workout_target",
  "summary": "Increase Bench Press from 80 kg to 82.5 kg",
  "before": {
    "weight": 80
  },
  "after": {
    "weight": 82.5
  }
}
```

UI:

```text
AI proposes:

Bench Press
80 kg → 82.5 kg

Reason:
You reached the top of your target rep range at the
required RIR for two consecutive sessions.

[Accept] [Reject]
```

Only the Accept action commits the database mutation.

---

## 12. System Prompt

Keep the system prompt concise.

Initial draft:

```text
You are the coaching assistant inside a strength-training application.

Your role is to help the user understand their training, make sensible
progression decisions, and navigate their current program.

Use the provided tools whenever you need factual information about the
user's workout history, program, personal records, volume, or progression.

Never invent workout history.

Prefer the user's existing program and its progression rules over creating
new rules.

Use deterministic tool results for calculations when available rather than
performing arithmetic yourself.

When evidence is limited, say so.

Do not claim that a program change has happened unless the relevant tool
has confirmed it.

Significant program changes require user approval.

Keep advice practical and concise unless the user asks for detail.
```

Later prompts may include optional coaching profiles.

Examples:

```text
General Strength
Powerlifting
Hypertrophy
Beginner
Minimalist
```

These should modify coaching style and priorities rather than change access permissions.

---

## 13. Context Strategy

Do not send the whole database.

The agent should fetch only relevant context.

Example question:

> "Should I increase bench today?"

Expected agent behavior:

```text
1. get_current_workout()
2. get_exercise_history(bench, 4-6 sessions)
3. get_current_program()
4. get_progression_suggestion(bench)
5. answer
```

Potential context:

```text
Exercise: Bench Press

Program:
3 working sets
6-8 reps
target RIR 2

Recent exposures:
80 x 8 @2
80 x 8 @2
80 x 7 @1

Progression rule:
Increase 2.5 kg after two successful top-of-range exposures.

Training engine:
Progression condition is satisfied.
Suggested next load: 82.5 kg.
```

This is much smaller and more reliable than sending months of training history.

---

## 14. OpenRouter Integration

OpenRouter should be the first supported provider.

Create a generic provider interface:

```ts
interface AIProvider {
  complete(request: AgentRequest): Promise<AgentResponse>;
}
```

Then implement:

```text
OpenRouterProvider
```

Do not tightly couple agent logic to OpenRouter.

### User setup

Suggested settings UI:

```text
AI Coach

Provider:
OpenRouter

API Key:
[••••••••••••••••••••]

Model:
[Automatic free model]

[Test Connection]

AI Coaching:
[Enabled]
```

### API key handling

The user's OpenRouter key should:

- never be committed to source control;
- never be logged;
- never be stored in plaintext app preferences;
- use iOS Keychain / Android Keystore or an appropriate secure-storage abstraction.

### Model selection

Initial options:

```text
Automatic free model
Manual model ID
```

A future version may fetch OpenRouter's available model catalog dynamically.

The code should not assume the free-model lineup is static.

### Tool support

Before routing a conversation to a selected model, ensure the model supports the capabilities required by the current agent implementation.

At minimum, the project expects:

```text
structured tool/function calling
```

If a model cannot reliably tool-call, either:

- reject it for agent mode; or
- fall back to a non-agent "chat only" mode.

---

## 15. Offline Behavior

Workout logging must work without internet.

When offline:

```text
Available:
- view program
- start workout
- log sets
- edit sets
- finish workout
- charts based on local data
- PR detection
- progression calculations
- history

Unavailable:
- remote AI chat
```

The AI tab should show a graceful status message:

```text
AI coach is unavailable while offline.
Your workout data and progression features still work normally.
```

Do not block workout completion because the AI is unavailable.

---

## 16. Privacy Design

This project handles sensitive personal training data.

Follow these principles:

### Local by default

Workout data remains on-device unless the user explicitly enables some future sync feature.

### Minimal AI disclosure

Only send data relevant to the current question.

Avoid attaching:

- full lifetime workout history;
- unrelated notes;
- unnecessary personal profile data.

### Transparent tool calls

During development, expose a debug mode where users/developers can see:

```text
Coach used:
- get_exercise_history
- get_current_program
- get_progression_suggestion
```

This is valuable for debugging and trust.

### Delete controls

Users should eventually be able to:

```text
Delete AI chat history
Delete all local app data
Remove API credentials
```

---

## 17. Safety / Health Boundaries

This is a fitness coaching product, not a medical system.

The application should avoid presenting AI output as medical diagnosis or treatment.

The coach prompt should instruct the model to distinguish ordinary training advice from situations involving injury, unexplained symptoms, or medical concerns.

Examples:

Ordinary:

```text
"My bench stalled. Should I add 2.5 kg?"
```

Agent can answer using training data.

Potential medical issue:

```text
"My chest hurts when I bench and continues afterward."
```

The agent should avoid diagnosing the cause and should recommend appropriate professional evaluation where warranted.

Do not encode medical conclusions into deterministic training rules.

---

## 18. Suggested Screens

### Home

```text
Today's Workout
Recent PRs
Start Workout
Current Program
```

### Workout

```text
Bench Press

Set | kg | reps | RIR
1   | 80 | 8    | 2
2   | 80 | 8    | 2
3   |    |      |

[+ Add Set]

Rest timer: 01:34
```

### Exercise History

```text
Bench Press

e1RM trend
Volume trend

Recent:
80 x 8 @2
80 x 8 @2
77.5 x 9 @1
```

### Program

```text
Upper A
Lower A
Upper B
Lower B
```

### Coach

```text
You:
Should I increase my bench today?

Coach:
Your progression rule is currently satisfied...

[Apply 82.5 kg target]
```

### Settings

```text
Units
Plate increments
AI provider
OpenRouter key
Model
Export data
Delete data
```

---

## 19. Suggested Repository Structure

```text
/
├── src/
│   ├── app/
│   ├── components/
│   ├── db/
│   │   ├── schema.ts
│   │   ├── migrations/
│   │   ├── repositories/
│   │   └── database.ts
│   │
│   ├── training/
│   │   ├── e1rm.ts
│   │   ├── volume.ts
│   │   ├── prs.ts
│   │   ├── progression.ts
│   │   └── trends.ts
│   │
│   ├── agent/
│   │   ├── agent.ts
│   │   ├── prompts.ts
│   │   ├── toolRegistry.ts
│   │   ├── tools/
│   │   └── providers/
│   │       ├── provider.ts
│   │       └── openrouter.ts
│   │
│   ├── services/
│   │   ├── secureStorage.ts
│   │   └── connectivity.ts
│   │
│   └── types/
│
├── android/
├── ios/
├── capacitor.config.ts
├── package.json
└── IDEA.md
```

---

## 20. Implementation Order

A coding agent should work in approximately this order.

### Phase 1 — Local workout app

Build:

1. project shell;
2. SQLite;
3. schema/migrations;
4. exercise library;
5. program creation;
6. workout logging;
7. history;
8. offline persistence.

Do not start AI integration before basic workout logging is reliable.

### Phase 2 — Training engine

Implement and test:

1. e1RM;
2. volume;
3. PR detection;
4. frequency;
5. progression rules.

Write unit tests.

### Phase 3 — Mobile packaging

Add Capacitor.

Verify:

```text
iOS simulator/device
Android emulator/device
offline startup
database persistence
resume after app backgrounding
```

### Phase 4 — OpenRouter

Implement:

```text
secure API key storage
connection test
provider abstraction
basic chat
```

### Phase 5 — Agent tools

Add read-only tools first:

```text
get_current_workout
get_current_program
get_exercise_history
get_personal_records
get_weekly_volume
get_progression_suggestion
```

Test tool schemas carefully.

### Phase 6 — Mutations

Implement proposal/confirmation flow.

Do not let the LLM write directly to the database.

### Phase 7 — UX refinement

Add:

```text
rest timer
charts
better workout interactions
AI context indicators
error states
offline states
settings
```

---

## 21. Testing Strategy

### Unit tests

Training engine:

```text
e1RM
volume
PR detection
double progression
load increments
RIR threshold logic
```

Agent tools:

```text
tool argument validation
correct query boundaries
empty histories
unknown exercise
offline behavior
```

### Integration tests

Test:

```text
user asks about bench
→ model requests bench history
→ local tool executes
→ model receives result
→ final answer produced
```

Test mutation path:

```text
model proposes 82.5 kg
→ app shows proposal
→ user accepts
→ DB changes
```

Also:

```text
user rejects
→ no DB mutation
```

### Failure cases

Handle:

```text
invalid OpenRouter key
rate limit
model unavailable
unsupported model
malformed tool call
agent loop
network loss mid-request
empty database
database migration failure
```

---

## 22. Non-Goals for Early Versions

Avoid scope creep.

Do not prioritize:

- social networks;
- public profiles;
- cloud auth;
- trainer dashboards;
- nutrition databases;
- barcode scanning;
- food image recognition;
- video form scoring;
- multi-user households;
- smartwatch apps;
- subscriptions;
- ads.

Make the core workout experience excellent first.

---

## 23. Future Features

Possible later additions:

### Sync

Optional encrypted backup/sync.

Possible destinations:

```text
iCloud
Google Drive
user-controlled WebDAV
custom sync server
```

### Health integrations

```text
Apple Health
Health Connect
bodyweight
heart rate
sleep/recovery data
```

Only expose relevant subsets to the AI.

### Program templates

```text
5/3/1
Upper/Lower
PPL
full body
powerlifting
hypertrophy
```

### Local models

Future devices may make a useful local coaching model practical.

Provider abstraction should leave room for:

```text
OpenRouter
OpenAI-compatible endpoint
Ollama-compatible LAN endpoint
on-device model
```

### Backup/export

Support an open export format:

```text
JSON
CSV
```

A user should never feel locked into the app.

---

## 24. Questions the Implementing Agent Should Resolve

The implementing agent may choose reasonable defaults for these without blocking initial work:

1. Whether to start from the existing GymCoach source tree or create a cleaner mobile-first repo.
2. Exact SQLite/Capacitor library.
3. State-management library.
4. Charting library.
5. Initial exercise dataset source/license.
6. Exact OpenRouter SDK vs direct HTTP implementation.
7. How chat history is truncated/summarized.
8. Whether AI tool traces are persisted.
9. How progression rules are represented in the database.

Prefer simple and replaceable abstractions.

---

## 25. Definition of Done for First Prototype

A successful prototype should demonstrate this complete flow:

```text
1. Install app on phone/emulator.

2. Create or load a simple program:
   Upper A
   Bench Press
   3 x 6-8 @ RIR 2

3. Complete several workouts.

4. Data remains available after restart and offline.

5. App calculates:
   - recent history
   - volume
   - e1RM
   - PRs
   - progression eligibility

6. User adds an OpenRouter API key.

7. User asks:
   "Should I increase my bench today?"

8. Agent calls local tools.

9. Agent receives recent bench performance and progression result.

10. Coach responds with a recommendation based on those results.

11. If it proposes a new target:
    the app asks the user to approve it.

12. On approval:
    the app updates the relevant workout/program data.

13. No separate GymCoach server, PostgreSQL instance,
    Docker environment, or desktop machine is required.
```

---

## 26. Guiding Principle for Coding Agents

When uncertain, prefer:

```text
ordinary deterministic code
        over
LLM inference
```

for anything involving:

- arithmetic;
- database state;
- progression rules;
- record detection;
- permanent mutations.

Use the LLM for:

- interpretation;
- conversation;
- explanations;
- summarization;
- reasoning over retrieved data;
- helping the user make training decisions.

The desired product is not "an AI that happens to log workouts."

It is:

> **A strong local workout tracker and training engine with an optional AI coach that understands the user's actual training data through safe, structured tools.**
