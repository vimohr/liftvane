import type { SessionRecord, SetRecord } from '@/training/types';
import { MUSCLES, type Muscle } from '@/types/domain';
import { z } from 'zod';
import type { SqlExecutor, SqlParams, SqlRow } from '../driver';
import { parseJsonColumn, toBool, toNumber, toNumberOrNull, toStringValue } from './rows';

/** A completed session of one exercise with loads in kg. */
export interface ExerciseSession extends SessionRecord {
  workoutName: string;
}

export interface MuscleSession extends ExerciseSession {
  exerciseId: string;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
}

const musclesSchema = z.array(z.enum(MUSCLES));

function toSetRecord(row: SqlRow): SetRecord {
  return {
    weight: toNumberOrNull(row.weight) ?? 0,
    reps: toNumberOrNull(row.reps) ?? 0,
    rir: toNumberOrNull(row.rir),
    isWarmup: toBool(row.is_warmup),
  };
}

/** Groups set rows (ordered by session) into sessions keyed by workout and optional extra key. */
function groupSessions<T extends ExerciseSession>(
  rows: readonly SqlRow[],
  makeSession: (row: SqlRow) => T,
  extraKey: (row: SqlRow) => string = () => '',
): T[] {
  const sessions: T[] = [];
  const byKey = new Map<string, T>();
  for (const row of rows) {
    const key = `${toStringValue(row.workout_id)}|${extraKey(row)}`;
    let session = byKey.get(key);
    if (!session) {
      session = makeSession(row);
      byKey.set(key, session);
      sessions.push(session);
    }
    session.sets.push(toSetRecord(row));
  }
  return sessions;
}

const baseSession = (row: SqlRow): ExerciseSession => ({
  workoutId: toStringValue(row.workout_id),
  workoutName: toStringValue(row.workout_name),
  date: toNumber(row.started_at),
  sets: [],
});

export interface SessionQueryOptions {
  /** Maximum number of sessions, most recent first. */
  limit?: number;
  /** Only sessions of workouts started before this time. */
  before?: number;
  /** Only sessions of workouts started at or after this time. */
  since?: number;
  excludeWorkoutId?: string;
}

async function querySessions(
  exec: SqlExecutor,
  filterColumn: 'we.exercise_id' | 'we.program_exercise_id',
  filterValue: string,
  { limit = 1000, before, since, excludeWorkoutId }: SessionQueryOptions,
): Promise<ExerciseSession[]> {
  const conditions = [`${filterColumn.replace('we.', 'we2.')} = ?`, 'w2.completed_at IS NOT NULL'];
  const params: (string | number)[] = [filterValue];
  if (before !== undefined) {
    conditions.push('w2.started_at < ?');
    params.push(before);
  }
  if (since !== undefined) {
    conditions.push('w2.started_at >= ?');
    params.push(since);
  }
  if (excludeWorkoutId !== undefined) {
    conditions.push('w2.id <> ?');
    params.push(excludeWorkoutId);
  }
  const rows = await exec.query(
    `SELECT w.id AS workout_id, w.name AS workout_name, w.started_at,
       s.weight, s.reps, s.rir, s.is_warmup
     FROM sets s
     JOIN workout_exercises we ON we.id = s.workout_exercise_id
     JOIN workouts w ON w.id = we.workout_id
     WHERE ${filterColumn} = ? AND s.completed_at IS NOT NULL
       AND w.id IN (
         SELECT w2.id FROM workouts w2 JOIN workout_exercises we2 ON we2.workout_id = w2.id
         WHERE ${conditions.join(' AND ')}
         GROUP BY w2.id ORDER BY w2.started_at DESC LIMIT ?)
     ORDER BY w.started_at DESC, we.sort_order, s.set_number`,
    [filterValue, ...params, limit] satisfies SqlParams,
  );
  return groupSessions(rows, baseSession);
}

/** Completed sessions of an exercise, most recent first. */
export function getExerciseSessions(
  exec: SqlExecutor,
  exerciseId: string,
  options: SessionQueryOptions = {},
): Promise<ExerciseSession[]> {
  return querySessions(exec, 'we.exercise_id', exerciseId, options);
}

/** Completed sessions of one program slot (the exposures used for progression), most recent first. */
export function getProgramSlotSessions(
  exec: SqlExecutor,
  programExerciseId: string,
  options: SessionQueryOptions = {},
): Promise<ExerciseSession[]> {
  return querySessions(exec, 'we.program_exercise_id', programExerciseId, options);
}

/** Completed sets since `since`, grouped per workout and exercise, with muscle tags. Oldest first. */
export async function getMuscleSessions(
  exec: SqlExecutor,
  { since, until }: { since: number; until?: number },
): Promise<MuscleSession[]> {
  const rows = await exec.query(
    `SELECT w.id AS workout_id, w.name AS workout_name, w.started_at, we.exercise_id,
       e.primary_muscles, e.secondary_muscles, s.weight, s.reps, s.rir, s.is_warmup
     FROM sets s
     JOIN workout_exercises we ON we.id = s.workout_exercise_id
     JOIN workouts w ON w.id = we.workout_id
     JOIN exercises e ON e.id = we.exercise_id
     WHERE s.completed_at IS NOT NULL AND w.completed_at IS NOT NULL AND w.started_at >= ?
       ${until === undefined ? '' : 'AND w.started_at < ?'}
     ORDER BY w.started_at, we.sort_order, s.set_number`,
    until === undefined ? [since] : [since, until],
  );
  return groupSessions(
    rows,
    (row) => ({
      ...baseSession(row),
      exerciseId: toStringValue(row.exercise_id),
      primaryMuscles: parseJsonColumn(
        row.primary_muscles,
        musclesSchema,
        'exercise primary muscles',
      ),
      secondaryMuscles: parseJsonColumn(
        row.secondary_muscles,
        musclesSchema,
        'exercise secondary muscles',
      ),
    }),
    (row) => toStringValue(row.exercise_id),
  );
}

export interface ExerciseUsage {
  exerciseId: string;
  sessions: number;
  lastPerformed: number;
}

/** Per exercise: number of completed sessions and the most recent one. */
export async function getExerciseUsage(exec: SqlExecutor): Promise<Map<string, ExerciseUsage>> {
  const rows = await exec.query(
    `SELECT we.exercise_id, COUNT(DISTINCT w.id) AS sessions, MAX(w.started_at) AS last_performed
     FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
     WHERE w.completed_at IS NOT NULL
     GROUP BY we.exercise_id`,
  );
  return new Map(
    rows.map((row) => [
      toStringValue(row.exercise_id),
      {
        exerciseId: toStringValue(row.exercise_id),
        sessions: toNumber(row.sessions),
        lastPerformed: toNumber(row.last_performed),
      },
    ]),
  );
}

/** Completed workouts per local day are computed by callers; this returns start times only. */
export async function getWorkoutStartTimes(exec: SqlExecutor, since: number): Promise<number[]> {
  const rows = await exec.query<{ started_at: number }>(
    'SELECT started_at FROM workouts WHERE completed_at IS NOT NULL AND started_at >= ? ORDER BY started_at',
    [since],
  );
  return rows.map((row) => Number(row.started_at));
}
