import type { Database } from './database';
import type { SqlExecutor } from './driver';
import { MIGRATIONS, type Migration } from './migrations';
import { assertLoggedDataPreserved, captureLoggedData } from './upgradeGuard';

export class MigrationError extends Error {
  constructor(
    readonly migration: Migration,
    cause: unknown,
  ) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`Database migration ${migration.version} (${migration.name}) failed: ${detail}`, {
      cause,
    });
    this.name = 'MigrationError';
  }
}

export class DatabaseTooNewError extends Error {
  constructor(
    readonly databaseVersion: number,
    readonly supportedVersion: number,
  ) {
    super(
      `The database was written by a newer app version (schema ${databaseVersion}; this app supports ${supportedVersion}). Update the app to open it.`,
    );
    this.name = 'DatabaseTooNewError';
  }
}

export async function getSchemaVersion(db: SqlExecutor): Promise<number> {
  const rows = await db.query<{ user_version: number }>('PRAGMA user_version');
  return Number(rows[0]?.user_version ?? 0);
}

/**
 * Applies all pending migrations in one transaction. A failure, including a later migration,
 * leaves the schema and every logged row at the version opened by this app.
 */
export async function migrate(
  db: Database,
  migrations: readonly Migration[] = MIGRATIONS,
  options: { beforeUpgrade?: (from: number, to: number) => Promise<void> } = {},
): Promise<{ from: number; to: number }> {
  const from = await getSchemaVersion(db);
  const latest = migrations.at(-1)?.version ?? 0;
  if (from > latest) {
    throw new DatabaseTooNewError(from, latest);
  }
  const pending = migrations.filter((migration) => migration.version > from);
  if (pending.length > 0) {
    // A failed backup must stop the upgrade before it changes the existing database.
    if (from > 0) await options.beforeUpgrade?.(from, latest);
    await db.transaction(async (tx) => {
      const loggedData = from > 0 ? await captureLoggedData(tx) : [];
      for (const migration of pending) {
        try {
          await tx.execScript(migration.sql);
          await tx.execScript(`PRAGMA user_version = ${Math.trunc(migration.version)}`);
        } catch (error) {
          throw new MigrationError(migration, error);
        }
      }
      try {
        await assertLoggedDataPreserved(tx, loggedData);
      } catch (error) {
        throw new MigrationError(pending.at(-1)!, error);
      }
    });
  }
  return { from, to: Math.max(from, latest) };
}
