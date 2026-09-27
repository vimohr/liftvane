/**
 * Tables affected when a row of the key table is deleted (ON DELETE CASCADE or SET NULL), used to
 * notify listeners about indirect changes. Keep in sync with the migrations.
 */
export const CASCADES: Readonly<Record<string, readonly string[]>> = {
  programs: ['program_days'],
  program_days: ['program_exercises', 'workouts'],
  program_exercises: ['workout_exercises'],
  workouts: ['workout_exercises'],
  workout_exercises: ['sets'],
  coach_conversations: ['coach_messages', 'coach_proposals'],
  coach_messages: ['coach_proposals'],
};

/** All application tables in an order that satisfies foreign keys when inserting. */
export const TABLES_IN_DEPENDENCY_ORDER = [
  'settings',
  'exercises',
  'programs',
  'program_days',
  'program_exercises',
  'workouts',
  'workout_exercises',
  'sets',
  'body_metrics',
  'coach_conversations',
  'coach_messages',
  'coach_proposals',
] as const;

export type TableName = (typeof TABLES_IN_DEPENDENCY_ORDER)[number];
