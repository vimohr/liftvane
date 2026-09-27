import { describe, expect, it } from 'vitest';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { DatabaseTooNewError, getSchemaVersion, migrate, MigrationError } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { createTestDatabase, loadSqlJs } from '../fixtures';

async function emptyDatabase(): Promise<Database> {
  return new Database(await SqlJsDriver.create(await loadSqlJs()));
}

describe('migrate', () => {
  it('migrates an empty database to the latest version and is idempotent', async () => {
    const db = await emptyDatabase();
    const latest = MIGRATIONS.at(-1)!.version;
    expect(await migrate(db)).toEqual({ from: 0, to: latest });
    expect(await getSchemaVersion(db)).toBe(latest);
    expect(await migrate(db)).toEqual({ from: latest, to: latest });
  });

  it('refuses databases written by a newer app version', async () => {
    const db = await emptyDatabase();
    await db.execScript('PRAGMA user_version = 99');
    await expect(migrate(db)).rejects.toBeInstanceOf(DatabaseTooNewError);
  });

  it('rolls back a failing migration and keeps the previous version', async () => {
    const db = await emptyDatabase();
    const broken = [
      ...MIGRATIONS,
      { version: 99, name: 'broken', sql: 'CREATE TABLE ok_table (x); CREATE TABLE bad (' },
    ];
    await expect(migrate(db, broken)).rejects.toBeInstanceOf(MigrationError);
    expect(await getSchemaVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(await db.query("SELECT name FROM sqlite_master WHERE name = 'ok_table'")).toHaveLength(
      0,
    );
  });
});

describe('schema constraints', () => {
  it('allows only one workout in progress', async () => {
    const db = await createTestDatabase({ seed: false });
    await db.run("INSERT INTO workouts (id, name, started_at) VALUES ('a', 'A', 1)");
    await expect(
      db.run("INSERT INTO workouts (id, name, started_at) VALUES ('b', 'B', 2)"),
    ).rejects.toThrow(/UNIQUE/);
    await db.run("UPDATE workouts SET completed_at = 5 WHERE id = 'a'");
    await db.run("INSERT INTO workouts (id, name, started_at) VALUES ('b', 'B', 6)");
  });

  it('allows only one active program', async () => {
    const db = await createTestDatabase({ seed: false });
    await db.run(
      "INSERT INTO programs (id, name, is_active, created_at, updated_at) VALUES ('a', 'A', 1, 1, 1)",
    );
    await expect(
      db.run(
        "INSERT INTO programs (id, name, is_active, created_at, updated_at) VALUES ('b', 'B', 1, 1, 1)",
      ),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('enforces foreign keys', async () => {
    const db = await createTestDatabase({ seed: false });
    await expect(
      db.run(
        "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order) VALUES ('x', 'missing', 'missing', 0)",
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});
