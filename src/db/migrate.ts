import type { Database } from './database';
import { MIGRATIONS, type Migration } from './migrations';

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

export async function getSchemaVersion(db: Database): Promise<number> {
  const rows = await db.query<{ user_version: number }>('PRAGMA user_version');
  return Number(rows[0]?.user_version ?? 0);
}

/**
 * Applies pending migrations, each in its own transaction together with the version bump, so a
 * failed migration leaves the database at the previous version.
 */
export async function migrate(
  db: Database,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<{ from: number; to: number }> {
  const from = await getSchemaVersion(db);
  const latest = migrations.at(-1)?.version ?? 0;
  if (from > latest) {
    throw new DatabaseTooNewError(from, latest);
  }
  for (const migration of migrations) {
    if (migration.version <= from) continue;
    try {
      await db.transaction(async (tx) => {
        await tx.execScript(migration.sql);
        await tx.execScript(`PRAGMA user_version = ${Math.trunc(migration.version)}`);
      });
    } catch (error) {
      throw new MigrationError(migration, error);
    }
  }
  return { from, to: Math.max(from, latest) };
}
