import type { Migration } from './types';

/** Initial schema. Times are epoch milliseconds; loads are kilograms. */
export const initialMigration: Migration = {
  version: 1,
  name: 'initial schema',
  sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE exercises (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  mechanic TEXT NOT NULL,
  equipment TEXT NOT NULL,
  primary_muscles TEXT NOT NULL DEFAULT '[]',
  secondary_muscles TEXT NOT NULL DEFAULT '[]',
  is_custom INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_exercises_name ON exercises (name COLLATE NOCASE) WHERE archived_at IS NULL;

CREATE TABLE programs (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_programs_single_active ON programs (is_active) WHERE is_active = 1;

CREATE TABLE program_days (
  id TEXT PRIMARY KEY NOT NULL,
  program_id TEXT NOT NULL REFERENCES programs (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);
CREATE INDEX idx_program_days_program ON program_days (program_id, sort_order);

CREATE TABLE program_exercises (
  id TEXT PRIMARY KEY NOT NULL,
  program_day_id TEXT NOT NULL REFERENCES program_days (id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises (id),
  sort_order INTEGER NOT NULL,
  target_sets INTEGER NOT NULL CHECK (target_sets BETWEEN 1 AND 20),
  min_reps INTEGER NOT NULL CHECK (min_reps BETWEEN 1 AND 100),
  max_reps INTEGER NOT NULL CHECK (max_reps BETWEEN 1 AND 100),
  target_rir REAL CHECK (target_rir IS NULL OR target_rir BETWEEN 0 AND 10),
  target_weight REAL CHECK (target_weight IS NULL OR target_weight >= 0),
  rest_seconds INTEGER CHECK (rest_seconds IS NULL OR rest_seconds BETWEEN 0 AND 1800),
  progression_rule TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  coach_note TEXT NOT NULL DEFAULT '',
  CHECK (max_reps >= min_reps)
);
CREATE INDEX idx_program_exercises_day ON program_exercises (program_day_id, sort_order);
CREATE INDEX idx_program_exercises_exercise ON program_exercises (exercise_id);

CREATE TABLE workouts (
  id TEXT PRIMARY KEY NOT NULL,
  program_day_id TEXT REFERENCES program_days (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  CHECK (completed_at IS NULL OR completed_at >= started_at)
);
CREATE INDEX idx_workouts_started ON workouts (started_at);
CREATE INDEX idx_workouts_program_day ON workouts (program_day_id);
-- At most one workout in progress.
CREATE UNIQUE INDEX idx_workouts_single_active ON workouts ((completed_at IS NULL)) WHERE completed_at IS NULL;

CREATE TABLE workout_exercises (
  id TEXT PRIMARY KEY NOT NULL,
  workout_id TEXT NOT NULL REFERENCES workouts (id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises (id),
  program_exercise_id TEXT REFERENCES program_exercises (id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  target_sets INTEGER,
  target_min_reps INTEGER,
  target_max_reps INTEGER,
  target_rir REAL,
  target_weight REAL,
  rest_seconds INTEGER
);
CREATE INDEX idx_workout_exercises_workout ON workout_exercises (workout_id, sort_order);
CREATE INDEX idx_workout_exercises_exercise ON workout_exercises (exercise_id);
CREATE INDEX idx_workout_exercises_program_exercise ON workout_exercises (program_exercise_id);

CREATE TABLE sets (
  id TEXT PRIMARY KEY NOT NULL,
  workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises (id) ON DELETE CASCADE,
  set_number INTEGER NOT NULL,
  weight REAL CHECK (weight IS NULL OR weight >= 0),
  reps INTEGER CHECK (reps IS NULL OR reps >= 0),
  rir REAL CHECK (rir IS NULL OR rir BETWEEN 0 AND 10),
  is_warmup INTEGER NOT NULL DEFAULT 0 CHECK (is_warmup IN (0, 1)),
  completed_at INTEGER,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_sets_workout_exercise ON sets (workout_exercise_id, set_number);

CREATE TABLE body_metrics (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  value REAL NOT NULL,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX idx_body_metrics_type_time ON body_metrics (type, recorded_at);

CREATE TABLE coach_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE coach_messages (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES coach_conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  trace TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_coach_messages_conversation ON coach_messages (conversation_id, created_at);

CREATE TABLE coach_proposals (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES coach_conversations (id) ON DELETE CASCADE,
  message_id TEXT REFERENCES coach_messages (id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  summary TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'superseded', 'failed')),
  error TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX idx_coach_proposals_conversation ON coach_proposals (conversation_id, created_at);
CREATE INDEX idx_coach_proposals_message ON coach_proposals (message_id);
`,
};
