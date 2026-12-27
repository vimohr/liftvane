import type { SqlExecutor, SqlRow } from './driver';

interface LoggedTable {
  table: string;
  rows: SqlRow[];
}

/** Existing history is immutable during schema upgrades; adding columns and rows is allowed. */
export async function captureLoggedData(db: SqlExecutor): Promise<LoggedTable[]> {
  const tables = await db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('workouts', 'workout_exercises', 'sets')",
  );
  const result: LoggedTable[] = [];
  for (const { name } of tables)
    result.push({ table: name, rows: await db.query(`SELECT * FROM ${name}`) });
  return result;
}

export async function assertLoggedDataPreserved(
  db: SqlExecutor,
  original: LoggedTable[],
): Promise<void> {
  for (const { table, rows } of original) {
    if (rows.length === 0) continue;
    const current = new Map((await db.query(`SELECT * FROM ${table}`)).map((row) => [row.id, row]));
    for (const before of rows) {
      const after = current.get(before.id);
      if (!after || Object.entries(before).some(([column, value]) => after[column] !== value)) {
        throw new Error(
          `The upgrade would change existing logged data in ${table}. It was rolled back to keep your workout history.`,
        );
      }
    }
  }
}
