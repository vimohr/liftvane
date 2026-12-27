import { describe, expect, it, vi } from 'vitest';
import { exportBackup } from '@/db/backup';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { DatabaseTooNewError, getSchemaVersion, migrate, MigrationError } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { createTestDatabase, loadSqlJs } from '../fixtures';

async function emptyDatabase(): Promise<Database> {
  return new Database(await SqlJsDriver.create(await loadSqlJs()));
}

describe('migrate', () => {
  it.each([
    'DELETE FROM workouts;\n',
    "UPDATE workouts SET name = 'rewritten history';\n",
    'DROP TABLE workouts;\n',
    'UPDATE sets SET weight = 0;\n',
    'DELETE FROM sets;\n',
  ])(
    'rejects a successful SQL migration that would lose or rewrite logged data: %s',
    async (sql) => {
      const db = await createTestDatabase();
      await db.run(
        "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('w', 'My workout', 1, 2)",
      );
      const [exercise] = await db.query<{ id: string }>('SELECT id FROM exercises LIMIT 1');
      await db.run(
        "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order) VALUES ('we', 'w', ?, 0)",
        [exercise!.id],
      );
      await db.run(
        "INSERT INTO sets (id, workout_exercise_id, set_number, weight, reps) VALUES ('s', 'we', 1, 80, 5)",
      );
      const before = await exportBackup(db, { now: 5 });
      await expect(
        migrate(db, [...MIGRATIONS, { version: 2, name: 'unsafe history change', sql }]),
      ).rejects.toBeInstanceOf(MigrationError);
      expect(await exportBackup(db, { now: 5 })).toEqual(before);
    },
  );
  it('preserves existing workouts and sets through a schema upgrade', async () => {
    const db = await createTestDatabase();
    const [exercise] = await db.query<{ id: string }>('SELECT id FROM exercises LIMIT 1');
    await db.run(
      "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('w', 'Logged workout', 1, 2)",
    );
    await db.run(
      "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order) VALUES ('we', 'w', ?, 0)",
      [exercise!.id],
    );
    await db.run(
      "INSERT INTO sets (id, workout_exercise_id, set_number, weight, reps) VALUES ('s', 'we', 1, 80, 5)",
    );
    const before = await exportBackup(db, { now: 5 });
    const beforeUpgrade = vi.fn(async () => {});
    await migrate(
      db,
      [
        ...MIGRATIONS,
        { version: 2, name: 'new metadata', sql: 'CREATE TABLE new_metadata (value TEXT);\n' },
      ],
      { beforeUpgrade },
    );
    expect(beforeUpgrade).toHaveBeenCalledWith(1, 2);
    for (const [table, rows] of Object.entries(before.tables)) {
      expect(await db.query(`SELECT * FROM ${table} ORDER BY rowid`)).toEqual(rows);
    }
  });

  it('rolls back all pending migrations if a later one fails, including changes to logged rows', async () => {
    const db = await createTestDatabase();
    await db.run(
      "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('w', 'Keep this workout', 1, 2)",
    );
    const before = await exportBackup(db, { now: 5 });
    const migrations = [
      ...MIGRATIONS,
      {
        version: 2,
        name: 'first',
        sql: "UPDATE workouts SET name = 'changed';\nCREATE TABLE earlier_migration (value TEXT);\n",
      },
      { version: 3, name: 'failing later migration', sql: 'CREATE TABLE bad (' },
    ];
    await expect(migrate(db, migrations)).rejects.toBeInstanceOf(MigrationError);
    expect(await getSchemaVersion(db)).toBe(1);
    expect(await exportBackup(db, { now: 5 })).toEqual(before);
    expect(
      await db.query("SELECT name FROM sqlite_master WHERE name = 'earlier_migration'"),
    ).toHaveLength(0);
  });

  it('does not touch data if the pre-migration backup fails, and does not back up a fresh or unchanged schema', async () => {
    const db = await createTestDatabase();
    const before = await exportBackup(db, { now: 5 });
    const beforeUpgrade = vi.fn(async () => {
      throw new Error('disk full');
    });
    const next = [
      ...MIGRATIONS,
      { version: 2, name: 'new table', sql: 'CREATE TABLE extra (x);\n' },
    ];
    await expect(migrate(db, next, { beforeUpgrade })).rejects.toThrow('disk full');
    expect(await exportBackup(db, { now: 5 })).toEqual(before);
    beforeUpgrade.mockClear();
    await migrate(db, MIGRATIONS, { beforeUpgrade });
    await migrate(await emptyDatabase(), MIGRATIONS, { beforeUpgrade });
    expect(beforeUpgrade).not.toHaveBeenCalled();
  });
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

  it('rolls back a failing initial upgrade to the original empty schema', async () => {
    const db = await emptyDatabase();
    const broken = [
      ...MIGRATIONS,
      { version: 99, name: 'broken', sql: 'CREATE TABLE ok_table (x); CREATE TABLE bad (' },
    ];
    await expect(migrate(db, broken)).rejects.toBeInstanceOf(MigrationError);
    expect(await getSchemaVersion(db)).toBe(0);
    expect(
      await db.query("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"),
    ).toHaveLength(0);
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
