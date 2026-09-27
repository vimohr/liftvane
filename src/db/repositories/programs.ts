import {
  DEFAULT_PROGRESSION_RULE,
  progressionRuleSchema,
  type ProgressionRule,
} from '@/training/types';
import type {
  Program,
  ProgramDay,
  ProgramDayDetail,
  ProgramDetail,
  ProgramExercise,
  ProgramExerciseDetail,
} from '@/types/domain';
import type { SqlExecutor, SqlRow } from '../driver';
import { NotFoundError, ValidationError } from '../errors';
import { newId } from '../ids';
import type { ProgramTemplate } from '../seed/templates';
import { mapExercise } from './exercises';
import {
  fromBool,
  parseJsonColumn,
  placeholders,
  toBool,
  toNumber,
  toNumberOrNull,
  toStringValue,
} from './rows';

const PROGRAM_COLUMNS = 'id, name, description, is_active, created_at, updated_at';
const PROGRAM_EXERCISE_COLUMNS =
  'id, program_day_id, exercise_id, sort_order, target_sets, min_reps, max_reps, target_rir, target_weight, rest_seconds, progression_rule, notes, coach_note';

function mapProgram(row: SqlRow): Program {
  return {
    id: toStringValue(row.id),
    name: toStringValue(row.name),
    description: toStringValue(row.description),
    isActive: toBool(row.is_active),
    createdAt: toNumber(row.created_at),
    updatedAt: toNumber(row.updated_at),
  };
}

function mapDay(row: SqlRow): ProgramDay {
  return {
    id: toStringValue(row.id),
    programId: toStringValue(row.program_id),
    name: toStringValue(row.name),
    sortOrder: toNumber(row.sort_order),
  };
}

export function mapProgramExercise(row: SqlRow): ProgramExercise {
  const id = toStringValue(row.id);
  return {
    id,
    programDayId: toStringValue(row.program_day_id),
    exerciseId: toStringValue(row.exercise_id),
    sortOrder: toNumber(row.sort_order),
    targetSets: toNumber(row.target_sets),
    minReps: toNumber(row.min_reps),
    maxReps: toNumber(row.max_reps),
    targetRir: toNumberOrNull(row.target_rir),
    targetWeight: toNumberOrNull(row.target_weight),
    restSeconds: toNumberOrNull(row.rest_seconds),
    progressionRule: parseJsonColumn(
      row.progression_rule,
      progressionRuleSchema,
      `program exercise ${id} rule`,
    ),
    notes: toStringValue(row.notes),
    coachNote: toStringValue(row.coach_note),
  };
}

export async function listPrograms(exec: SqlExecutor): Promise<(Program & { dayCount: number })[]> {
  const rows = await exec.query(
    `SELECT ${PROGRAM_COLUMNS.split(', ')
      .map((column) => `p.${column}`)
      .join(', ')},
       (SELECT COUNT(*) FROM program_days d WHERE d.program_id = p.id) AS day_count
     FROM programs p ORDER BY p.is_active DESC, p.updated_at DESC`,
  );
  return rows.map((row) => ({ ...mapProgram(row), dayCount: toNumber(row.day_count) }));
}

export async function getProgram(exec: SqlExecutor, id: string): Promise<Program> {
  const rows = await exec.query(`SELECT ${PROGRAM_COLUMNS} FROM programs WHERE id = ?`, [id]);
  if (!rows[0]) throw new NotFoundError('Program', id);
  return mapProgram(rows[0]);
}

export async function getProgramDetail(exec: SqlExecutor, id: string): Promise<ProgramDetail> {
  const program = await getProgram(exec, id);
  const days = (
    await exec.query(
      'SELECT id, program_id, name, sort_order FROM program_days WHERE program_id = ? ORDER BY sort_order',
      [id],
    )
  ).map(mapDay);
  const exerciseRows = await exec.query(
    `SELECT ${PROGRAM_EXERCISE_COLUMNS.split(', ')
      .map((column) => `pe.${column}`)
      .join(', ')},
       e.id AS e_id, e.name AS e_name, e.category AS e_category, e.mechanic AS e_mechanic,
       e.equipment AS e_equipment, e.primary_muscles AS e_primary_muscles,
       e.secondary_muscles AS e_secondary_muscles, e.is_custom AS e_is_custom,
       e.archived_at AS e_archived_at, e.created_at AS e_created_at, e.updated_at AS e_updated_at
     FROM program_exercises pe
     JOIN program_days d ON d.id = pe.program_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE d.program_id = ?
     ORDER BY d.sort_order, pe.sort_order`,
    [id],
  );
  const byDay = new Map<string, ProgramExerciseDetail[]>();
  for (const row of exerciseRows) {
    const detail: ProgramExerciseDetail = {
      ...mapProgramExercise(row),
      exercise: mapExercise(prefixed(row, 'e_')),
    };
    const list = byDay.get(detail.programDayId) ?? [];
    list.push(detail);
    byDay.set(detail.programDayId, list);
  }
  const detailedDays: ProgramDayDetail[] = days.map((day) => ({
    ...day,
    exercises: byDay.get(day.id) ?? [],
  }));
  return { ...program, days: detailedDays };
}

/** Extracts columns with a prefix (used for joined rows). */
export function prefixed(row: SqlRow, prefix: string): SqlRow {
  const result: SqlRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith(prefix)) result[key.slice(prefix.length)] = value;
  }
  return result;
}

export async function getActiveProgramId(exec: SqlExecutor): Promise<string | null> {
  const rows = await exec.query<{ id: string }>('SELECT id FROM programs WHERE is_active = 1');
  return rows[0]?.id ?? null;
}

export async function getActiveProgramDetail(exec: SqlExecutor): Promise<ProgramDetail | null> {
  const id = await getActiveProgramId(exec);
  return id ? getProgramDetail(exec, id) : null;
}

function validateName(name: string, what: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    throw new ValidationError(`${what} names must be between 1 and 80 characters.`);
  }
  return trimmed;
}

export async function createProgram(
  exec: SqlExecutor,
  input: { name: string; description?: string; activate?: boolean },
  now = Date.now(),
): Promise<string> {
  const name = validateName(input.name, 'Program');
  return exec.transaction(async (tx) => {
    const id = newId();
    await tx.run(`INSERT INTO programs (${PROGRAM_COLUMNS}) VALUES ${placeholders(6)}`, [
      id,
      name,
      input.description?.trim() ?? '',
      0,
      now,
      now,
    ]);
    if (input.activate) await setActiveProgram(tx, id, now);
    return id;
  });
}

export async function updateProgram(
  exec: SqlExecutor,
  id: string,
  patch: { name?: string; description?: string },
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const program = await getProgram(tx, id);
    await tx.run('UPDATE programs SET name = ?, description = ?, updated_at = ? WHERE id = ?', [
      patch.name === undefined ? program.name : validateName(patch.name, 'Program'),
      patch.description === undefined ? program.description : patch.description.trim(),
      now,
      id,
    ]);
  });
}

/** Makes `id` the only active program; `null` deactivates all programs. */
export async function setActiveProgram(
  exec: SqlExecutor,
  id: string | null,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    await tx.run('UPDATE programs SET is_active = 0 WHERE is_active = 1');
    if (id === null) return;
    const result = await tx.run('UPDATE programs SET is_active = 1, updated_at = ? WHERE id = ?', [
      now,
      id,
    ]);
    if (result.changes === 0) throw new NotFoundError('Program', id);
  });
}

export async function deleteProgram(exec: SqlExecutor, id: string): Promise<void> {
  await exec.run('DELETE FROM programs WHERE id = ?', [id]);
}

async function touchProgram(exec: SqlExecutor, programId: string, now: number): Promise<void> {
  await exec.run('UPDATE programs SET updated_at = ? WHERE id = ?', [now, programId]);
}

export async function addProgramDay(
  exec: SqlExecutor,
  programId: string,
  name: string,
  now = Date.now(),
): Promise<string> {
  const valid = validateName(name, 'Day');
  return exec.transaction(async (tx) => {
    await getProgram(tx, programId);
    const rows = await tx.query<{ next: number }>(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM program_days WHERE program_id = ?',
      [programId],
    );
    const id = newId();
    await tx.run(
      'INSERT INTO program_days (id, program_id, name, sort_order) VALUES (?, ?, ?, ?)',
      [id, programId, valid, Number(rows[0]?.next ?? 0)],
    );
    await touchProgram(tx, programId, now);
    return id;
  });
}

export async function getProgramDay(exec: SqlExecutor, id: string): Promise<ProgramDay> {
  const rows = await exec.query(
    'SELECT id, program_id, name, sort_order FROM program_days WHERE id = ?',
    [id],
  );
  if (!rows[0]) throw new NotFoundError('Program day', id);
  return mapDay(rows[0]);
}

export async function renameProgramDay(
  exec: SqlExecutor,
  id: string,
  name: string,
  now = Date.now(),
): Promise<void> {
  const valid = validateName(name, 'Day');
  await exec.transaction(async (tx) => {
    const day = await getProgramDay(tx, id);
    await tx.run('UPDATE program_days SET name = ? WHERE id = ?', [valid, id]);
    await touchProgram(tx, day.programId, now);
  });
}

export async function deleteProgramDay(
  exec: SqlExecutor,
  id: string,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const day = await getProgramDay(tx, id);
    await tx.run('DELETE FROM program_days WHERE id = ?', [id]);
    await renumber(tx, 'program_days', 'program_id', day.programId);
    await touchProgram(tx, day.programId, now);
  });
}

/** Moves a row to `toIndex` within its parent and renumbers siblings contiguously. */
async function moveWithinParent(
  exec: SqlExecutor,
  table: 'program_days' | 'program_exercises',
  parentColumn: 'program_id' | 'program_day_id',
  parentId: string,
  id: string,
  toIndex: number,
): Promise<void> {
  const rows = await exec.query<{ id: string }>(
    `SELECT id FROM ${table} WHERE ${parentColumn} = ? ORDER BY sort_order`,
    [parentId],
  );
  const ids = rows.map((row) => row.id);
  const from = ids.indexOf(id);
  if (from === -1) throw new NotFoundError(table, id);
  ids.splice(from, 1);
  ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, id);
  for (const [index, rowId] of ids.entries()) {
    await exec.run(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [index, rowId]);
  }
}

async function renumber(
  exec: SqlExecutor,
  table: 'program_days' | 'program_exercises',
  parentColumn: 'program_id' | 'program_day_id',
  parentId: string,
): Promise<void> {
  const rows = await exec.query<{ id: string }>(
    `SELECT id FROM ${table} WHERE ${parentColumn} = ? ORDER BY sort_order`,
    [parentId],
  );
  for (const [index, row] of rows.entries()) {
    await exec.run(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [index, row.id]);
  }
}

export async function moveProgramDay(
  exec: SqlExecutor,
  id: string,
  toIndex: number,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const day = await getProgramDay(tx, id);
    await moveWithinParent(tx, 'program_days', 'program_id', day.programId, id, toIndex);
    await touchProgram(tx, day.programId, now);
  });
}

export interface ProgramExerciseInput {
  exerciseId: string;
  targetSets: number;
  minReps: number;
  maxReps: number;
  targetRir: number | null;
  /** kg */
  targetWeight: number | null;
  restSeconds: number | null;
  progressionRule: ProgressionRule;
  notes: string;
}

export const DEFAULT_PROGRAM_EXERCISE: Omit<ProgramExerciseInput, 'exerciseId'> = {
  targetSets: 3,
  minReps: 8,
  maxReps: 12,
  targetRir: 2,
  targetWeight: null,
  restSeconds: null,
  progressionRule: DEFAULT_PROGRESSION_RULE,
  notes: '',
};

export function validateProgramExerciseInput<T extends Partial<ProgramExerciseInput>>(input: T): T {
  const check = (condition: boolean, message: string) => {
    if (!condition) throw new ValidationError(message);
  };
  if (input.targetSets !== undefined) {
    check(
      Number.isInteger(input.targetSets) && input.targetSets >= 1 && input.targetSets <= 20,
      'Sets must be between 1 and 20.',
    );
  }
  if (input.minReps !== undefined) {
    check(
      Number.isInteger(input.minReps) && input.minReps >= 1 && input.minReps <= 100,
      'Reps must be between 1 and 100.',
    );
  }
  if (input.maxReps !== undefined) {
    check(
      Number.isInteger(input.maxReps) && input.maxReps >= 1 && input.maxReps <= 100,
      'Reps must be between 1 and 100.',
    );
  }
  if (input.minReps !== undefined && input.maxReps !== undefined) {
    check(input.maxReps >= input.minReps, 'The top of the rep range must be at least the bottom.');
  }
  if (input.targetRir !== undefined && input.targetRir !== null) {
    check(input.targetRir >= 0 && input.targetRir <= 10, 'RIR must be between 0 and 10.');
  }
  if (input.targetWeight !== undefined && input.targetWeight !== null) {
    check(
      Number.isFinite(input.targetWeight) && input.targetWeight >= 0 && input.targetWeight <= 1000,
      'Weight must be between 0 and 1000 kg.',
    );
  }
  if (input.restSeconds !== undefined && input.restSeconds !== null) {
    check(
      Number.isInteger(input.restSeconds) && input.restSeconds >= 0 && input.restSeconds <= 1800,
      'Rest must be between 0 and 30 minutes.',
    );
  }
  if (input.progressionRule !== undefined) {
    check(
      progressionRuleSchema.safeParse(input.progressionRule).success,
      'Invalid progression rule.',
    );
  }
  return input;
}

export async function getProgramExercise(exec: SqlExecutor, id: string): Promise<ProgramExercise> {
  const rows = await exec.query(
    `SELECT ${PROGRAM_EXERCISE_COLUMNS} FROM program_exercises WHERE id = ?`,
    [id],
  );
  if (!rows[0]) throw new NotFoundError('Program exercise', id);
  return mapProgramExercise(rows[0]);
}

export async function getProgramExerciseDetail(
  exec: SqlExecutor,
  id: string,
): Promise<ProgramExerciseDetail> {
  const programExercise = await getProgramExercise(exec, id);
  const rows = await exec.query(
    `SELECT id, name, category, mechanic, equipment, primary_muscles, secondary_muscles, is_custom, archived_at, created_at, updated_at
     FROM exercises WHERE id = ?`,
    [programExercise.exerciseId],
  );
  if (!rows[0]) throw new NotFoundError('Exercise', programExercise.exerciseId);
  return { ...programExercise, exercise: mapExercise(rows[0]) };
}

async function programIdForDay(exec: SqlExecutor, dayId: string): Promise<string> {
  return (await getProgramDay(exec, dayId)).programId;
}

export async function addProgramExercise(
  exec: SqlExecutor,
  dayId: string,
  input: ProgramExerciseInput,
  now = Date.now(),
): Promise<string> {
  const valid = validateProgramExerciseInput(input);
  return exec.transaction(async (tx) => {
    const programId = await programIdForDay(tx, dayId);
    const rows = await tx.query<{ next: number }>(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM program_exercises WHERE program_day_id = ?',
      [dayId],
    );
    const id = newId();
    await tx.run(
      `INSERT INTO program_exercises (${PROGRAM_EXERCISE_COLUMNS}) VALUES ${placeholders(13)}`,
      [
        id,
        dayId,
        valid.exerciseId,
        Number(rows[0]?.next ?? 0),
        valid.targetSets,
        valid.minReps,
        valid.maxReps,
        valid.targetRir,
        valid.targetWeight,
        valid.restSeconds,
        JSON.stringify(valid.progressionRule),
        valid.notes.trim(),
        '',
      ],
    );
    await touchProgram(tx, programId, now);
    return id;
  });
}

export type ProgramExercisePatch = Partial<ProgramExerciseInput> & { coachNote?: string };

export async function updateProgramExercise(
  exec: SqlExecutor,
  id: string,
  patch: ProgramExercisePatch,
  now = Date.now(),
): Promise<ProgramExercise> {
  return exec.transaction(async (tx) => {
    const current = await getProgramExercise(tx, id);
    const next = validateProgramExerciseInput({ ...current, ...patch });
    await tx.run(
      `UPDATE program_exercises SET exercise_id = ?, target_sets = ?, min_reps = ?, max_reps = ?, target_rir = ?,
         target_weight = ?, rest_seconds = ?, progression_rule = ?, notes = ?, coach_note = ? WHERE id = ?`,
      [
        next.exerciseId,
        next.targetSets,
        next.minReps,
        next.maxReps,
        next.targetRir,
        next.targetWeight,
        next.restSeconds,
        JSON.stringify(next.progressionRule),
        next.notes.trim(),
        next.coachNote.trim(),
        id,
      ],
    );
    await touchProgram(tx, await programIdForDay(tx, current.programDayId), now);
    return getProgramExercise(tx, id);
  });
}

export async function deleteProgramExercise(
  exec: SqlExecutor,
  id: string,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getProgramExercise(tx, id);
    await tx.run('DELETE FROM program_exercises WHERE id = ?', [id]);
    await renumber(tx, 'program_exercises', 'program_day_id', current.programDayId);
    await touchProgram(tx, await programIdForDay(tx, current.programDayId), now);
  });
}

export async function moveProgramExercise(
  exec: SqlExecutor,
  id: string,
  toIndex: number,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const current = await getProgramExercise(tx, id);
    await moveWithinParent(
      tx,
      'program_exercises',
      'program_day_id',
      current.programDayId,
      id,
      toIndex,
    );
    await touchProgram(tx, await programIdForDay(tx, current.programDayId), now);
  });
}

/** Program exercises of the active program that use `exerciseId`. */
export async function findActiveProgramSlots(
  exec: SqlExecutor,
  exerciseId: string,
): Promise<ProgramExercise[]> {
  const rows = await exec.query(
    `SELECT ${PROGRAM_EXERCISE_COLUMNS.split(', ')
      .map((column) => `pe.${column}`)
      .join(', ')}
     FROM program_exercises pe
     JOIN program_days d ON d.id = pe.program_day_id
     JOIN programs p ON p.id = d.program_id
     WHERE p.is_active = 1 AND pe.exercise_id = ?
     ORDER BY d.sort_order, pe.sort_order`,
    [exerciseId],
  );
  return rows.map(mapProgramExercise);
}

export async function createProgramFromTemplate(
  exec: SqlExecutor,
  template: ProgramTemplate,
  { activate = true, now = Date.now() }: { activate?: boolean; now?: number } = {},
): Promise<string> {
  return exec.transaction(async (tx) => {
    const programId = await createProgram(
      tx,
      { name: template.name, description: template.description },
      now,
    );
    for (const day of template.days) {
      const dayId = await addProgramDay(tx, programId, day.name, now);
      for (const slot of day.exercises) {
        await addProgramExercise(
          tx,
          dayId,
          {
            exerciseId: slot.exerciseId,
            targetSets: slot.sets,
            minReps: slot.minReps,
            maxReps: slot.maxReps,
            targetRir: slot.rir,
            targetWeight: null,
            restSeconds: slot.restSeconds ?? null,
            progressionRule: slot.rule ?? DEFAULT_PROGRESSION_RULE,
            notes: '',
          },
          now,
        );
      }
    }
    if (activate) await setActiveProgram(tx, programId, now);
    return programId;
  });
}

/**
 * The program day to train next: the day after the most recently completed workout of the active
 * program, wrapping around; the first day if none has been trained.
 */
export async function getNextProgramDay(
  exec: SqlExecutor,
  program: ProgramDetail,
): Promise<ProgramDayDetail | null> {
  if (program.days.length === 0) return null;
  const rows = await exec.query<{ program_day_id: string }>(
    `SELECT w.program_day_id FROM workouts w
     JOIN program_days d ON d.id = w.program_day_id
     WHERE d.program_id = ? AND w.completed_at IS NOT NULL
     ORDER BY w.started_at DESC LIMIT 1`,
    [program.id],
  );
  const lastDayId = rows[0]?.program_day_id;
  const lastIndex = program.days.findIndex((day) => day.id === lastDayId);
  return program.days[(lastIndex + 1) % program.days.length] ?? null;
}

export { fromBool };
