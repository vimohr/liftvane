import { z } from 'zod';
import type { Database } from './database';
import type { SqlExecutor, SqlRow, SqlValue } from './driver';
import { ValidationError } from './errors';
import { getSchemaVersion } from './migrate';
import { MIGRATIONS } from './migrations';
import { seedExercises } from './repositories/exercises';
import { chunk, placeholders } from './repositories/rows';
import { TABLES_IN_DEPENDENCY_ORDER, type TableName } from './schema';

export const BACKUP_FORMAT = 'liftvane-backup';
export const BACKUP_VERSION = 1;

const sqlValueSchema = z.union([z.string(), z.number(), z.null()]);

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), sqlValueSchema))),
});

export type BackupFile = z.infer<typeof backupSchema>;

export interface ExportOptions {
  /** Coach conversations are personal and often not needed in a backup. */
  includeCoachHistory?: boolean;
  now?: number;
}

const COACH_TABLES: readonly TableName[] = [
  'coach_conversations',
  'coach_messages',
  'coach_proposals',
];

/**
 * Serializes all app data (never credentials: the API key lives in secure storage, not SQLite)
 * into an open JSON format.
 */
export async function exportBackup(
  db: SqlExecutor,
  { includeCoachHistory = true, now = Date.now() }: ExportOptions = {},
): Promise<BackupFile> {
  return db.transaction(async (tx) => {
    const schemaVersion = await getSchemaVersion(tx);
    const tables: Record<string, SqlRow[]> = {};
    for (const table of TABLES_IN_DEPENDENCY_ORDER) {
      if (!includeCoachHistory && COACH_TABLES.includes(table)) continue;
      tables[table] = await tx.query(`SELECT * FROM ${table} ORDER BY rowid`);
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      schemaVersion,
      exportedAt: new Date(now).toISOString(),
      tables,
    };
  });
}

export function parseBackup(raw: unknown): BackupFile {
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('This file is not a valid Liftvane backup.');
  }
  const supported = MIGRATIONS.at(-1)?.version ?? 0;
  if (parsed.data.schemaVersion > supported) {
    throw new ValidationError(
      'This backup was created by a newer app version. Update the app first.',
    );
  }
  if (parsed.data.schemaVersion < supported) {
    // Older schemas would need data migrations that do not exist yet; refuse rather than guess.
    throw new ValidationError('This backup was created by an older, incompatible app version.');
  }
  return parsed.data;
}

async function tableColumns(db: Database, table: string): Promise<Set<string>> {
  const rows = await db.query<{ name: string }>(`PRAGMA table_info(${table})`);
  return new Set(rows.map((row) => row.name));
}

/**
 * Replaces all app data with the backup contents in one transaction. Unknown tables and columns
 * are rejected so a crafted file cannot inject SQL identifiers.
 */
export async function restoreBackup(db: Database, raw: unknown): Promise<void> {
  const backup = parseBackup(raw);
  const columnsByTable = new Map<string, Set<string>>();
  for (const table of TABLES_IN_DEPENDENCY_ORDER) {
    columnsByTable.set(table, await tableColumns(db, table));
  }
  for (const [table, rows] of Object.entries(backup.tables)) {
    const allowed = columnsByTable.get(table);
    if (!allowed) throw new ValidationError(`The backup contains an unknown table: ${table}`);
    for (const row of rows) {
      for (const column of Object.keys(row)) {
        if (!allowed.has(column))
          throw new ValidationError(`The backup contains an unknown column: ${table}.${column}`);
      }
    }
  }

  await db.transaction(async (tx) => {
    for (const table of [...TABLES_IN_DEPENDENCY_ORDER].reverse()) {
      await tx.run(`DELETE FROM ${table}`);
    }
    for (const table of TABLES_IN_DEPENDENCY_ORDER) {
      const rows = backup.tables[table] ?? [];
      if (rows.length === 0) continue;
      const columns = [...columnsByTable.get(table)!].filter((column) => column in rows[0]!);
      const size = Math.max(1, Math.floor(900 / columns.length));
      for (const batch of chunk(rows, size)) {
        const values: SqlValue[] = batch.flatMap((row) =>
          columns.map((column) => row[column] ?? null),
        );
        await tx.run(
          `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${placeholders(columns.length, batch.length)}`,
          values,
        );
      }
    }
  });
}

/** Deletes all app data (programs, workouts, metrics, coach history, settings) and restores the built-in exercise library. */
export async function wipeAllData(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    for (const table of [...TABLES_IN_DEPENDENCY_ORDER].reverse()) {
      await tx.run(`DELETE FROM ${table}`);
    }
    await seedExercises(tx);
  });
}
