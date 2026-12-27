import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportBackup } from '@/db/backup';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { getSchemaVersion, migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { seedExercises } from '@/db/repositories/exercises';
import { snapshotDatabase } from '@/db/snapshot';
import { loadSqlJs } from '../fixtures';

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true });
});

async function prepareInstalledDatabase() {
  const directory = await mkdtemp(join(tmpdir(), 'liftvane-upgrade-'));
  directories.push(directory);
  const path = join(directory, 'liftvane.sqlite');
  let firstOpen = true;
  const open = async () => {
    const initial = firstOpen;
    firstOpen = false;
    const driver = await SqlJsDriver.create(await loadSqlJs(), {
      persistence: {
        load: async () => (initial ? null : new Uint8Array(await readFile(path))),
        save: async (image) => {
          await writeFile(path, image);
        },
      },
    });
    return new Database(driver);
  };
  const oldApp = await open();
  await migrate(oldApp);
  await seedExercises(oldApp);
  const [exercise] = await oldApp.query<{ id: string }>('SELECT id FROM exercises LIMIT 1');
  await oldApp.run(
    "INSERT INTO workouts (id, name, started_at, completed_at) VALUES ('logged', 'My workout', 1, 2)",
  );
  await oldApp.run(
    "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order) VALUES ('we', 'logged', ?, 0)",
    [exercise!.id],
  );
  await oldApp.run(
    "INSERT INTO sets (id, workout_exercise_id, set_number, weight, reps, completed_at) VALUES ('s', 'we', 1, 80, 5, 2)",
  );
  const backup = await exportBackup(oldApp, { now: 5 });
  await oldApp.close();
  return { directory, open, backup };
}

describe('persisted workout data across app upgrades', () => {
  it('survives closing the old app, reopening its SQLite file in the new app, and reopening again after migration', async () => {
    const { directory, open, backup } = await prepareInstalledDatabase();
    const nextApp = await open();
    const nextMigrations = [
      ...MIGRATIONS,
      { version: 2, name: 'metadata', sql: 'CREATE TABLE app_metadata (value TEXT);\n' },
    ];
    const recoveryPath = join(directory, 'pre-upgrade.json');
    await migrate(nextApp, nextMigrations, {
      beforeUpgrade: async () => {
        await writeFile(recoveryPath, JSON.stringify(await snapshotDatabase(nextApp)));
      },
    });
    await nextApp.close();
    const reopened = await open();
    expect(await getSchemaVersion(reopened)).toBe(2);
    for (const [table, rows] of Object.entries(backup.tables)) {
      expect(await reopened.query(`SELECT * FROM ${table} ORDER BY rowid`)).toEqual(rows);
    }
    const recovery = JSON.parse(await readFile(recoveryPath, 'utf8'));
    expect(recovery.schemaVersion).toBe(1);
    expect(recovery.tables.sets).toEqual(backup.tables.sets);
    await reopened.close();
  });

  it('keeps logged data on disk even when a later migration fails after earlier row changes', async () => {
    const { open, backup } = await prepareInstalledDatabase();
    const nextApp = await open();
    const broken = [
      ...MIGRATIONS,
      {
        version: 2,
        name: 'earlier change',
        sql: "UPDATE sets SET weight = 0;\nUPDATE workouts SET name = 'changed';\n",
      },
      { version: 3, name: 'later failure', sql: 'CREATE TABLE broken (' },
    ];
    await expect(migrate(nextApp, broken)).rejects.toThrow('later failure');
    await nextApp.close();
    const reopened = await open();
    expect(await exportBackup(reopened, { now: 5 })).toEqual(backup);
    await reopened.close();
  });
});
