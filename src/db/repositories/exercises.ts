import { z } from 'zod';
import {
  EQUIPMENT,
  EXERCISE_CATEGORIES,
  MECHANICS,
  MUSCLES,
  type Equipment,
  type Exercise,
  type ExerciseCategory,
  type Mechanic,
  type Muscle,
} from '@/types/domain';
import type { SqlExecutor, SqlRow, SqlValue } from '../driver';
import { NotFoundError, ValidationError } from '../errors';
import { newId } from '../ids';
import { EXERCISE_SEED_VERSION, SEED_EXERCISES } from '../seed/exercises';
import {
  chunk,
  parseJsonColumn,
  placeholders,
  toBool,
  toNumber,
  toNumberOrNull,
  toStringValue,
} from './rows';
import { getMetaValue, setMetaValue } from './settings';

const musclesSchema = z.array(z.enum(MUSCLES));
const SEED_VERSION_KEY = 'exercise_seed_version';
const COLUMNS =
  'id, name, category, mechanic, equipment, primary_muscles, secondary_muscles, is_custom, archived_at, created_at, updated_at';

export function mapExercise(row: SqlRow): Exercise {
  const id = toStringValue(row.id);
  return {
    id,
    name: toStringValue(row.name),
    category: z.enum(EXERCISE_CATEGORIES).catch('full_body').parse(row.category),
    mechanic: z.enum(MECHANICS).catch('compound').parse(row.mechanic),
    equipment: z.enum(EQUIPMENT).catch('other').parse(row.equipment),
    primaryMuscles: parseJsonColumn(
      row.primary_muscles,
      musclesSchema,
      `exercise ${id} primary muscles`,
    ),
    secondaryMuscles: parseJsonColumn(
      row.secondary_muscles,
      musclesSchema,
      `exercise ${id} secondary muscles`,
    ),
    isCustom: toBool(row.is_custom),
    archivedAt: toNumberOrNull(row.archived_at),
    createdAt: toNumber(row.created_at),
    updatedAt: toNumber(row.updated_at),
  };
}

/** Inserts built-in exercises added since the stored seed version. Existing rows are untouched. */
export async function seedExercises(exec: SqlExecutor, now = Date.now()): Promise<number> {
  return exec.transaction(async (tx) => {
    const stored = Number((await getMetaValue(tx, SEED_VERSION_KEY)) ?? 0);
    if (stored >= EXERCISE_SEED_VERSION) return 0;
    let inserted = 0;
    // Stay well below SQLite's historical limit of 999 bound parameters per statement.
    for (const batch of chunk(SEED_EXERCISES, 40)) {
      const values: SqlValue[] = batch.flatMap((exercise) => [
        exercise.id,
        exercise.name,
        exercise.category,
        exercise.mechanic,
        exercise.equipment,
        JSON.stringify(exercise.primaryMuscles),
        JSON.stringify(exercise.secondaryMuscles),
        0,
        null,
        now,
        now,
      ]);
      const result = await tx.run(
        `INSERT OR IGNORE INTO exercises (${COLUMNS}) VALUES ${placeholders(11, batch.length)}`,
        values,
      );
      inserted += result.changes;
    }
    await setMetaValue(tx, SEED_VERSION_KEY, String(EXERCISE_SEED_VERSION), now);
    return inserted;
  });
}

export async function listExercises(
  exec: SqlExecutor,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<Exercise[]> {
  const rows = await exec.query(
    `SELECT ${COLUMNS} FROM exercises ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY name COLLATE NOCASE`,
  );
  return rows.map(mapExercise);
}

export async function getExercise(exec: SqlExecutor, id: string): Promise<Exercise> {
  const rows = await exec.query(`SELECT ${COLUMNS} FROM exercises WHERE id = ?`, [id]);
  if (!rows[0]) throw new NotFoundError('Exercise', id);
  return mapExercise(rows[0]);
}

export async function findExerciseByExactName(
  exec: SqlExecutor,
  name: string,
): Promise<Exercise | null> {
  const rows = await exec.query(
    `SELECT ${COLUMNS} FROM exercises WHERE name = ? COLLATE NOCASE AND archived_at IS NULL`,
    [name.trim()],
  );
  return rows[0] ? mapExercise(rows[0]) : null;
}

export interface ExerciseInput {
  name: string;
  category: ExerciseCategory;
  mechanic: Mechanic;
  equipment: Equipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
}

function validateExerciseInput(input: ExerciseInput): ExerciseInput {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    throw new ValidationError('Exercise names must be between 2 and 80 characters.');
  }
  if (input.primaryMuscles.length === 0) {
    throw new ValidationError('Choose at least one primary muscle.');
  }
  return {
    ...input,
    name,
    secondaryMuscles: input.secondaryMuscles.filter(
      (muscle) => !input.primaryMuscles.includes(muscle),
    ),
  };
}

export async function createCustomExercise(
  exec: SqlExecutor,
  input: ExerciseInput,
  now = Date.now(),
): Promise<Exercise> {
  const valid = validateExerciseInput(input);
  return exec.transaction(async (tx) => {
    if (await findExerciseByExactName(tx, valid.name)) {
      throw new ValidationError(`An exercise named “${valid.name}” already exists.`);
    }
    const id = newId();
    await tx.run(`INSERT INTO exercises (${COLUMNS}) VALUES ${placeholders(11)}`, [
      id,
      valid.name,
      valid.category,
      valid.mechanic,
      valid.equipment,
      JSON.stringify(valid.primaryMuscles),
      JSON.stringify(valid.secondaryMuscles),
      1,
      null,
      now,
      now,
    ]);
    return getExercise(tx, id);
  });
}

export async function updateCustomExercise(
  exec: SqlExecutor,
  id: string,
  input: ExerciseInput,
  now = Date.now(),
): Promise<Exercise> {
  const valid = validateExerciseInput(input);
  return exec.transaction(async (tx) => {
    const existing = await getExercise(tx, id);
    if (!existing.isCustom) throw new ValidationError('Built-in exercises cannot be edited.');
    const clash = await findExerciseByExactName(tx, valid.name);
    if (clash && clash.id !== id) {
      throw new ValidationError(`An exercise named “${valid.name}” already exists.`);
    }
    await tx.run(
      `UPDATE exercises SET name = ?, category = ?, mechanic = ?, equipment = ?, primary_muscles = ?,
         secondary_muscles = ?, updated_at = ? WHERE id = ?`,
      [
        valid.name,
        valid.category,
        valid.mechanic,
        valid.equipment,
        JSON.stringify(valid.primaryMuscles),
        JSON.stringify(valid.secondaryMuscles),
        now,
        id,
      ],
    );
    return getExercise(tx, id);
  });
}

/** Hides a custom exercise from the library while keeping its history. */
export async function archiveExercise(
  exec: SqlExecutor,
  id: string,
  now = Date.now(),
): Promise<void> {
  await exec.transaction(async (tx) => {
    const existing = await getExercise(tx, id);
    if (!existing.isCustom) throw new ValidationError('Built-in exercises cannot be deleted.');
    const used = await tx.query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM program_exercises WHERE exercise_id = ?',
      [id],
    );
    if (Number(used[0]?.count ?? 0) > 0) {
      throw new ValidationError(
        'This exercise is part of a program. Remove it from the program first.',
      );
    }
    await tx.run('UPDATE exercises SET archived_at = ?, updated_at = ? WHERE id = ?', [
      now,
      now,
      id,
    ]);
  });
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Ranks exercises by how well their name matches a free-text query: exact matches first, then
 * prefix, then all query tokens contained in the name. `boost` (e.g. how often each exercise was
 * trained) breaks ties within a match class.
 */
export function searchExercises(
  exercises: readonly Exercise[],
  query: string,
  limit = 10,
  boost: ReadonlyMap<string, number> = new Map(),
): Exercise[] {
  const needle = normalize(query);
  if (needle === '') return exercises.slice(0, limit);
  const tokens = needle.split(' ');
  const scored: { exercise: Exercise; score: number }[] = [];
  for (const exercise of exercises) {
    const name = normalize(exercise.name);
    const id = normalize(exercise.id);
    let score = 0;
    if (name === needle || id === needle) score = 100;
    else if (name.startsWith(needle)) score = 80;
    else if (name.includes(needle)) score = 60;
    else if (tokens.every((token) => name.includes(token))) score = 40;
    else {
      const hits = tokens.filter((token) => token.length > 2 && name.includes(token)).length;
      if (hits > 0) score = 10 * hits;
    }
    if (score > 0) {
      const usage = Math.min(boost.get(exercise.id) ?? 0, 9);
      scored.push({ exercise, score: score + usage - name.length / 1000 });
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.exercise);
}
