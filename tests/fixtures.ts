import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { migrate } from '@/db/migrate';
import { seedExercises } from '@/db/repositories/exercises';
import type { SessionRecord, SetRecord } from '@/training/types';

/** Builds a working set from a compact `[weight, reps, rir?]` tuple. */
export function set(
  weight: number,
  reps: number,
  rir: number | null = null,
  isWarmup = false,
): SetRecord {
  return { weight, reps, rir, isWarmup };
}

let counter = 0;

/** Builds a session on a local calendar date (YYYY-MM-DD) at 18:00. */
export function session(date: string, sets: SetRecord[], workoutId?: string): SessionRecord {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  counter += 1;
  return {
    workoutId: workoutId ?? `w${counter}`,
    date: new Date(year, month - 1, day, 18, 0, 0).getTime(),
    sets,
  };
}

export function localTime(date: string, hours = 12): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day, hours, 0, 0).getTime();
}

let sqlJs: Promise<SqlJsStatic> | null = null;

export function loadSqlJs(): Promise<SqlJsStatic> {
  sqlJs ??= initSqlJs();
  return sqlJs;
}

/** Fixed reference time for deterministic tests: Wednesday 2026-09-23 12:00 local time. */
export const T0 = new Date(2026, 8, 23, 12, 0, 0).getTime();

/** In-memory database with the full schema and (optionally) the exercise library. */
export async function createTestDatabase({
  seed = true,
}: { seed?: boolean } = {}): Promise<Database> {
  const driver = await SqlJsDriver.create(await loadSqlJs());
  const db = new Database(driver);
  await migrate(db);
  if (seed) await seedExercises(db, T0);
  return db;
}
