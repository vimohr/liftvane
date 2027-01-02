import type {
  Workout,
  WorkoutDetail,
  WorkoutExercise,
  WorkoutExerciseDetail,
  WorkoutSet,
  WorkoutSummary,
} from '@/types/domain';
import type { SqlExecutor, SqlRow } from '../driver';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { newId } from '../ids';
import { mapExercise } from './exercises';
import { getProgramDetail, getProgramDay, prefixed } from './programs';
import {
  fromBool,
  placeholders,
  toBool,
  toNumber,
  toNumberOrNull,
  toStringOrNull,
  toStringValue,
} from './rows';

const WORKOUT_COLUMNS = 'id, program_day_id, name, started_at, completed_at, notes';
const WORKOUT_EXERCISE_COLUMNS =
  'id, workout_id, exercise_id, program_exercise_id, sort_order, notes, target_sets, target_min_reps, target_max_reps, target_rir, target_weight, rest_seconds';
const SET_COLUMNS =
  'id, workout_exercise_id, set_number, weight, reps, rir, is_warmup, completed_at, notes';
const EXERCISE_JOIN_COLUMNS = `e.id AS e_id, e.name AS e_name, e.category AS e_category, e.mechanic AS e_mechanic,
  e.equipment AS e_equipment, e.primary_muscles AS e_primary_muscles, e.secondary_muscles AS e_secondary_muscles,
  e.is_custom AS e_is_custom, e.archived_at AS e_archived_at, e.created_at AS e_created_at, e.updated_at AS e_updated_at`;

function mapWorkout(row: SqlRow): Workout {
  return {
    id: toStringValue(row.id),
    programDayId: toStringOrNull(row.program_day_id),
    name: toStringValue(row.name),
    startedAt: toNumber(row.started_at),
    completedAt: toNumberOrNull(row.completed_at),
    notes: toStringValue(row.notes),
  };
}

function mapWorkoutExercise(row: SqlRow): WorkoutExercise {
  const sets = toNumberOrNull(row.target_sets);
  const minReps = toNumberOrNull(row.target_min_reps);
  const maxReps = toNumberOrNull(row.target_max_reps);
  return {
    id: toStringValue(row.id),
    workoutId: toStringValue(row.workout_id),
    exerciseId: toStringValue(row.exercise_id),
    programExerciseId: toStringOrNull(row.program_exercise_id),
    sortOrder: toNumber(row.sort_order),
    notes: toStringValue(row.notes),
    target:
      sets !== null && minReps !== null && maxReps !== null
        ? {
            sets,
            minReps,
            maxReps,
            rir: toNumberOrNull(row.target_rir),
            weight: toNumberOrNull(row.target_weight),
          }
        : null,
    restSeconds: toNumberOrNull(row.rest_seconds),
  };
}

export function mapSet(row: SqlRow): WorkoutSet {
  return {
    id: toStringValue(row.id),
    workoutExerciseId: toStringValue(row.workout_exercise_id),
    setNumber: toNumber(row.set_number),
    weight: toNumberOrNull(row.weight),
    reps: toNumberOrNull(row.reps),
    rir: toNumberOrNull(row.rir),
    isWarmup: toBool(row.is_warmup),
    completedAt: toNumberOrNull(row.completed_at),
    notes: toStringValue(row.notes),
  };
}

export async function getActiveWorkoutId(exec: SqlExecutor): Promise<string | null> {
  const rows = await exec.query<{ id: string }>(
    'SELECT id FROM workouts WHERE completed_at IS NULL LIMIT 1',
  );
  return rows[0]?.id ?? null;
}

export async function getWorkout(exec: SqlExecutor, id: string): Promise<Workout> {
  const rows = await exec.query(`SELECT ${WORKOUT_COLUMNS} FROM workouts WHERE id = ?`, [id]);
  if (!rows[0]) throw new NotFoundError('Workout', id);
  return mapWorkout(rows[0]);
}

export async function getWorkoutDetail(exec: SqlExecutor, id: string): Promise<WorkoutDetail> {
  const rows = await exec.query(
    `SELECT ${WORKOUT_COLUMNS.split(', ')
      .map((column) => `w.${column}`)
      .join(', ')},
       d.name AS day_name, p.name AS program_name
     FROM workouts w
     LEFT JOIN program_days d ON d.id = w.program_day_id
     LEFT JOIN programs p ON p.id = d.program_id
     WHERE w.id = ?`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Workout', id);
  const exerciseRows = await exec.query(
    `SELECT ${WORKOUT_EXERCISE_COLUMNS.split(', ')
      .map((column) => `we.${column}`)
      .join(', ')}, ${EXERCISE_JOIN_COLUMNS}
     FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id
     WHERE we.workout_id = ? ORDER BY we.sort_order`,
    [id],
  );
  const setRows = await exec.query(
    `SELECT ${SET_COLUMNS.split(', ')
      .map((column) => `s.${column}`)
      .join(', ')}
     FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
     WHERE we.workout_id = ? ORDER BY we.sort_order, s.set_number`,
    [id],
  );
  const setsByExercise = new Map<string, WorkoutSet[]>();
  for (const setRow of setRows) {
    const set = mapSet(setRow);
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push(set);
    setsByExercise.set(set.workoutExerciseId, list);
  }
  const exercises: WorkoutExerciseDetail[] = exerciseRows.map((exerciseRow) => {
    const workoutExercise = mapWorkoutExercise(exerciseRow);
    return {
      ...workoutExercise,
      exercise: mapExercise(prefixed(exerciseRow, 'e_')),
      sets: setsByExercise.get(workoutExercise.id) ?? [],
    };
  });
  return {
    ...mapWorkout(row),
    programDayName: toStringOrNull(row.day_name),
    programName: toStringOrNull(row.program_name),
    exercises,
  };
}

async function assertNoActiveWorkout(exec: SqlExecutor): Promise<void> {
  if (await getActiveWorkoutId(exec)) {
    throw new ConflictError('A workout is already in progress. Finish or discard it first.');
  }
}

export interface StartWorkoutOptions {
  now?: number;
  /** Overrides the program target load (kg) per program exercise id, e.g. applied progressions. */
  targetWeights?: ReadonlyMap<string, number | null>;
}

/**
 * Starts a workout for a program day: copies each prescription into the workout and creates one
 * pending set per target set. Throws ConflictError if another workout is in progress.
 */
export async function startProgramWorkout(
  exec: SqlExecutor,
  programDayId: string,
  { now = Date.now(), targetWeights }: StartWorkoutOptions = {},
): Promise<string> {
  return exec.transaction(async (tx) => {
    await assertNoActiveWorkout(tx);
    const day = await getProgramDay(tx, programDayId);
    const program = await getProgramDetail(tx, day.programId);
    const dayDetail = program.days.find((candidate) => candidate.id === programDayId);
    if (!dayDetail) throw new NotFoundError('Program day', programDayId);
    const workoutId = newId();
    await tx.run(`INSERT INTO workouts (${WORKOUT_COLUMNS}) VALUES ${placeholders(6)}`, [
      workoutId,
      programDayId,
      dayDetail.name,
      now,
      null,
      '',
    ]);
    for (const [index, slot] of dayDetail.exercises.entries()) {
      const workoutExerciseId = newId();
      const weight = targetWeights?.has(slot.id)
        ? (targetWeights.get(slot.id) ?? null)
        : slot.targetWeight;
      await tx.run(
        `INSERT INTO workout_exercises (${WORKOUT_EXERCISE_COLUMNS}) VALUES ${placeholders(12)}`,
        [
          workoutExerciseId,
          workoutId,
          slot.exerciseId,
          slot.id,
          index,
          '',
          slot.targetSets,
          slot.minReps,
          slot.maxReps,
          slot.targetRir,
          weight,
          slot.restSeconds,
        ],
      );
      for (let setNumber = 1; setNumber <= slot.targetSets; setNumber += 1) {
        await insertPendingSet(tx, workoutExerciseId, setNumber);
      }
    }
    return workoutId;
  });
}

export async function startEmptyWorkout(
  exec: SqlExecutor,
  name = 'Workout',
  now = Date.now(),
): Promise<string> {
  return exec.transaction(async (tx) => {
    await assertNoActiveWorkout(tx);
    const id = newId();
    await tx.run(`INSERT INTO workouts (${WORKOUT_COLUMNS}) VALUES ${placeholders(6)}`, [
      id,
      null,
      name.trim() || 'Workout',
      now,
      null,
      '',
    ]);
    return id;
  });
}

async function insertPendingSet(
  exec: SqlExecutor,
  workoutExerciseId: string,
  setNumber: number,
  isWarmup = false,
): Promise<string> {
  const id = newId();
  await exec.run(`INSERT INTO sets (${SET_COLUMNS}) VALUES ${placeholders(9)}`, [
    id,
    workoutExerciseId,
    setNumber,
    null,
    null,
    null,
    fromBool(isWarmup),
    null,
    '',
  ]);
  return id;
}

async function getWorkoutExercise(exec: SqlExecutor, id: string): Promise<WorkoutExercise> {
  const rows = await exec.query(
    `SELECT ${WORKOUT_EXERCISE_COLUMNS} FROM workout_exercises WHERE id = ?`,
    [id],
  );
  if (!rows[0]) throw new NotFoundError('Workout exercise', id);
  return mapWorkoutExercise(rows[0]);
}

export async function addWorkoutExercise(
  exec: SqlExecutor,
  workoutId: string,
  exerciseId: string,
  { initialSets = 1 }: { initialSets?: number } = {},
): Promise<string> {
  return exec.transaction(async (tx) => {
    await getWorkout(tx, workoutId);
    const rows = await tx.query<{ next: number }>(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM workout_exercises WHERE workout_id = ?',
      [workoutId],
    );
    const id = newId();
    await tx.run(
      `INSERT INTO workout_exercises (${WORKOUT_EXERCISE_COLUMNS}) VALUES ${placeholders(12)}`,
      [
        id,
        workoutId,
        exerciseId,
        null,
        Number(rows[0]?.next ?? 0),
        '',
        null,
        null,
        null,
        null,
        null,
        null,
      ],
    );
    for (let setNumber = 1; setNumber <= initialSets; setNumber += 1) {
      await insertPendingSet(tx, id, setNumber);
    }
    return id;
  });
}

export async function removeWorkoutExercise(
  exec: SqlExecutor,
  workoutExerciseId: string,
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getWorkoutExercise(tx, workoutExerciseId);
    await tx.run('DELETE FROM workout_exercises WHERE id = ?', [workoutExerciseId]);
    const rows = await tx.query<{ id: string }>(
      'SELECT id FROM workout_exercises WHERE workout_id = ? ORDER BY sort_order',
      [current.workoutId],
    );
    for (const [index, row] of rows.entries()) {
      await tx.run('UPDATE workout_exercises SET sort_order = ? WHERE id = ?', [index, row.id]);
    }
  });
}

/** Swaps the exercise of a workout slot. The program link is dropped because the prescription no longer applies. */
export async function replaceWorkoutExercise(
  exec: SqlExecutor,
  workoutExerciseId: string,
  exerciseId: string,
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getWorkoutExercise(tx, workoutExerciseId);
    if (current.exerciseId === exerciseId) return;
    await tx.run(
      'UPDATE workout_exercises SET exercise_id = ?, program_exercise_id = NULL, target_weight = NULL WHERE id = ?',
      [exerciseId, workoutExerciseId],
    );
  });
}

export async function moveWorkoutExercise(
  exec: SqlExecutor,
  workoutExerciseId: string,
  toIndex: number,
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getWorkoutExercise(tx, workoutExerciseId);
    const rows = await tx.query<{ id: string }>(
      'SELECT id FROM workout_exercises WHERE workout_id = ? ORDER BY sort_order',
      [current.workoutId],
    );
    const ids = rows.map((row) => row.id).filter((id) => id !== workoutExerciseId);
    ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, workoutExerciseId);
    for (const [index, id] of ids.entries()) {
      await tx.run('UPDATE workout_exercises SET sort_order = ? WHERE id = ?', [index, id]);
    }
  });
}

export async function updateWorkoutExerciseNotes(
  exec: SqlExecutor,
  workoutExerciseId: string,
  notes: string,
): Promise<void> {
  await exec.run('UPDATE workout_exercises SET notes = ? WHERE id = ?', [
    notes.trim(),
    workoutExerciseId,
  ]);
}

/** Updates the target load (kg) of a workout slot, e.g. after accepting a coach proposal. */
export async function updateWorkoutExerciseTargetWeight(
  exec: SqlExecutor,
  workoutExerciseId: string,
  weightKg: number | null,
): Promise<void> {
  await exec.run('UPDATE workout_exercises SET target_weight = ? WHERE id = ?', [
    weightKg,
    workoutExerciseId,
  ]);
}

export async function addSet(
  exec: SqlExecutor,
  workoutExerciseId: string,
  { isWarmup = false }: { isWarmup?: boolean } = {},
): Promise<string> {
  return exec.transaction(async (tx) => {
    await getWorkoutExercise(tx, workoutExerciseId);
    const rows = await tx.query<{ next: number }>(
      'SELECT COALESCE(MAX(set_number), 0) + 1 AS next FROM sets WHERE workout_exercise_id = ?',
      [workoutExerciseId],
    );
    return insertPendingSet(tx, workoutExerciseId, Number(rows[0]?.next ?? 1), isWarmup);
  });
}

export async function getSet(exec: SqlExecutor, id: string): Promise<WorkoutSet> {
  const rows = await exec.query(`SELECT ${SET_COLUMNS} FROM sets WHERE id = ?`, [id]);
  if (!rows[0]) throw new NotFoundError('Set', id);
  return mapSet(rows[0]);
}

export interface SetPatch {
  /** kg */
  weight?: number | null;
  reps?: number | null;
  rir?: number | null;
  isWarmup?: boolean;
  notes?: string;
}

function validateSetPatch(patch: SetPatch): void {
  if (
    patch.weight !== undefined &&
    patch.weight !== null &&
    !(patch.weight >= 0 && patch.weight <= 1000)
  ) {
    throw new ValidationError('Weight must be between 0 and 1000 kg.');
  }
  if (
    patch.reps !== undefined &&
    patch.reps !== null &&
    !(Number.isInteger(patch.reps) && patch.reps >= 0 && patch.reps <= 1000)
  ) {
    throw new ValidationError('Reps must be a whole number between 0 and 1000.');
  }
  if (patch.rir !== undefined && patch.rir !== null && !(patch.rir >= 0 && patch.rir <= 10)) {
    throw new ValidationError('RIR must be between 0 and 10.');
  }
}

export async function updateSet(
  exec: SqlExecutor,
  id: string,
  patch: SetPatch,
): Promise<WorkoutSet> {
  validateSetPatch(patch);
  return exec.transaction(async (tx) => {
    const current = await getSet(tx, id);
    const next = { ...current, ...patch };
    await tx.run(
      'UPDATE sets SET weight = ?, reps = ?, rir = ?, is_warmup = ?, notes = ? WHERE id = ?',
      [next.weight, next.reps, next.rir, fromBool(next.isWarmup), next.notes, id],
    );
    return { ...next };
  });
}

/** Marks a set as done with the given values. Weight and reps are required. */
export async function completeSet(
  exec: SqlExecutor,
  id: string,
  values: { weight: number; reps: number; rir: number | null },
  now = Date.now(),
): Promise<WorkoutSet> {
  validateSetPatch(values);
  return exec.transaction(async (tx) => {
    await getSet(tx, id);
    await tx.run('UPDATE sets SET weight = ?, reps = ?, rir = ?, completed_at = ? WHERE id = ?', [
      values.weight,
      values.reps,
      values.rir,
      now,
      id,
    ]);
    return getSet(tx, id);
  });
}

export async function uncompleteSet(exec: SqlExecutor, id: string): Promise<void> {
  await exec.run('UPDATE sets SET completed_at = NULL WHERE id = ?', [id]);
}

export async function deleteSet(exec: SqlExecutor, id: string): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getSet(tx, id);
    await tx.run('DELETE FROM sets WHERE id = ?', [id]);
    const rows = await tx.query<{ id: string }>(
      'SELECT id FROM sets WHERE workout_exercise_id = ? ORDER BY set_number',
      [current.workoutExerciseId],
    );
    for (const [index, row] of rows.entries()) {
      await tx.run('UPDATE sets SET set_number = ? WHERE id = ?', [index + 1, row.id]);
    }
  });
}

export interface FinishWorkoutOptions {
  now?: number;
  /** Pending sets that already have weight and reps are marked done instead of being removed. */
  completeFilledSets?: boolean;
}

/**
 * Completes the workout. Pending sets are removed (or completed, see options) and exercises left
 * without sets are dropped, so history only contains what was performed.
 */
export async function finishWorkout(
  exec: SqlExecutor,
  workoutId: string,
  { now = Date.now(), completeFilledSets = false }: FinishWorkoutOptions = {},
): Promise<void> {
  await exec.transaction(async (tx) => {
    const workout = await getWorkout(tx, workoutId);
    if (workout.completedAt !== null) throw new ConflictError('This workout is already finished.');
    if (completeFilledSets) {
      await tx.run(
        `UPDATE sets SET completed_at = ?
         WHERE completed_at IS NULL AND weight IS NOT NULL AND reps IS NOT NULL AND reps > 0
           AND workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)`,
        [now, workoutId],
      );
    }
    await tx.run(
      `DELETE FROM sets WHERE completed_at IS NULL
         AND workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)`,
      [workoutId],
    );
    await tx.run(
      `DELETE FROM workout_exercises WHERE workout_id = ?
         AND NOT EXISTS (SELECT 1 FROM sets s WHERE s.workout_exercise_id = workout_exercises.id)`,
      [workoutId],
    );
    const remaining = await tx.query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
       WHERE we.workout_id = ?`,
      [workoutId],
    );
    if (Number(remaining[0]?.count ?? 0) === 0) {
      throw new ValidationError(
        'Complete at least one set before finishing, or discard the workout.',
      );
    }
    await tx.run('UPDATE workouts SET completed_at = ? WHERE id = ?', [
      Math.max(now, workout.startedAt),
      workoutId,
    ]);
  });
}

export async function deleteWorkout(exec: SqlExecutor, workoutId: string): Promise<void> {
  await exec.run('DELETE FROM workouts WHERE id = ?', [workoutId]);
}

export async function updateWorkout(
  exec: SqlExecutor,
  workoutId: string,
  patch: { name?: string; notes?: string; startedAt?: number; completedAt?: number | null },
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getWorkout(tx, workoutId);
    const next = { ...current, ...patch };
    if (next.name.trim() === '') throw new ValidationError('The workout needs a name.');
    if (next.completedAt !== null && next.completedAt < next.startedAt) {
      throw new ValidationError('The end time must be after the start time.');
    }
    await tx.run(
      'UPDATE workouts SET name = ?, notes = ?, started_at = ?, completed_at = ? WHERE id = ?',
      [next.name.trim(), next.notes, next.startedAt, next.completedAt, workoutId],
    );
  });
}

export interface WorkoutEdit {
  name: string;
  startedAt: number;
  completedAt: number;
  /** In their new order. Entries without an id are added; stored ones that are missing are deleted. */
  exercises: {
    id: string | null;
    exerciseId: string;
    sets: {
      id: string | null;
      /** kg */
      weight: number;
      reps: number;
      rir: number | null;
      isWarmup: boolean;
    }[];
  }[];
}

/**
 * Replaces the content of a finished workout in one transaction. As after `finishWorkout`, every
 * set is done and every exercise has at least one set.
 */
export async function saveWorkoutEdit(
  exec: SqlExecutor,
  workoutId: string,
  edit: WorkoutEdit,
  now = Date.now(),
): Promise<void> {
  if (edit.exercises.length === 0 || edit.exercises.some(({ sets }) => sets.length === 0)) {
    throw new ValidationError('A workout needs at least one set. You can delete it instead.');
  }
  if (edit.exercises.some(({ sets }) => sets.some((set) => set.reps < 1))) {
    throw new ValidationError('Every set needs at least 1 rep.');
  }
  if (edit.completedAt > now) throw new ValidationError('The workout cannot end in the future.');
  await exec.transaction(async (tx) => {
    const current = await getWorkoutDetail(tx, workoutId);
    if (current.completedAt === null) {
      throw new ConflictError('This workout is still in progress.');
    }
    const { name, startedAt, completedAt } = edit;
    await updateWorkout(tx, workoutId, { name, startedAt, completedAt });

    const stored = new Map(current.exercises.map((exercise) => [exercise.id, exercise]));
    const kept = new Set(edit.exercises.map((exercise) => exercise.id));
    for (const id of stored.keys()) if (!kept.has(id)) await removeWorkoutExercise(tx, id);

    for (const [index, exercise] of edit.exercises.entries()) {
      let id = exercise.id;
      if (id === null) {
        id = await addWorkoutExercise(tx, workoutId, exercise.exerciseId, { initialSets: 0 });
      } else if (!stored.has(id)) {
        throw new NotFoundError('Workout exercise', id);
      }
      await replaceWorkoutExercise(tx, id, exercise.exerciseId);
      await moveWorkoutExercise(tx, id, index);

      const storedSets = new Set(stored.get(id)?.sets.map((set) => set.id));
      const keptSets = new Set(exercise.sets.map((set) => set.id));
      for (const setId of storedSets) if (!keptSets.has(setId)) await deleteSet(tx, setId);
      for (const { id: setId, weight, reps, rir, isWarmup } of exercise.sets) {
        if (setId === null) {
          const added = await addSet(tx, id, { isWarmup });
          await completeSet(tx, added, { weight, reps, rir }, completedAt);
        } else if (storedSets.has(setId)) {
          await updateSet(tx, setId, { weight, reps, rir, isWarmup });
        } else {
          throw new NotFoundError('Set', setId);
        }
      }
    }
  });
}

export async function listWorkoutSummaries(
  exec: SqlExecutor,
  { limit = 30, offset = 0, since }: { limit?: number; offset?: number; since?: number } = {},
): Promise<WorkoutSummary[]> {
  const rows = await exec.query(
    `SELECT w.id, w.name, w.started_at, w.completed_at,
       COUNT(DISTINCT we.id) AS exercise_count,
       COUNT(s.id) AS completed_sets,
       COALESCE(SUM(CASE WHEN s.is_warmup = 0 THEN s.weight * s.reps ELSE 0 END), 0) AS tonnage
     FROM workouts w
     LEFT JOIN workout_exercises we ON we.workout_id = w.id
     LEFT JOIN sets s ON s.workout_exercise_id = we.id AND s.completed_at IS NOT NULL
     WHERE w.completed_at IS NOT NULL ${since === undefined ? '' : 'AND w.started_at >= ?'}
     GROUP BY w.id
     ORDER BY w.started_at DESC
     LIMIT ? OFFSET ?`,
    since === undefined ? [limit, offset] : [since, limit, offset],
  );
  if (rows.length === 0) return [];
  const ids = rows.map((row) => toStringValue(row.id));
  const nameRows = await exec.query(
    `SELECT we.workout_id, e.name FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id
     WHERE we.workout_id IN (${ids.map(() => '?').join(', ')}) ORDER BY we.sort_order`,
    ids,
  );
  const names = new Map<string, string[]>();
  for (const row of nameRows) {
    const workoutId = toStringValue(row.workout_id);
    const list = names.get(workoutId) ?? [];
    list.push(toStringValue(row.name));
    names.set(workoutId, list);
  }
  return rows.map((row) => ({
    id: toStringValue(row.id),
    name: toStringValue(row.name),
    startedAt: toNumber(row.started_at),
    completedAt: toNumberOrNull(row.completed_at),
    exerciseCount: toNumber(row.exercise_count),
    completedSets: toNumber(row.completed_sets),
    tonnage: toNumber(row.tonnage),
    exerciseNames: names.get(toStringValue(row.id)) ?? [],
  }));
}

export async function hasWorkoutCompletedAfter(exec: SqlExecutor, time: number): Promise<boolean> {
  const rows = await exec.query('SELECT 1 FROM workouts WHERE completed_at > ? LIMIT 1', [time]);
  return rows.length > 0;
}

export async function countCompletedWorkouts(exec: SqlExecutor, since?: number): Promise<number> {
  const rows = await exec.query<{ count: number }>(
    `SELECT COUNT(*) AS count FROM workouts WHERE completed_at IS NOT NULL ${since === undefined ? '' : 'AND started_at >= ?'}`,
    since === undefined ? [] : [since],
  );
  return Number(rows[0]?.count ?? 0);
}
