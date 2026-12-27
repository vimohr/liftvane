import { describe, expect, it } from 'vitest';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { snapshotDatabase } from '@/db/snapshot';
import { loadSqlJs } from '../fixtures';

describe('old database snapshots', () => {
  it('captures unknown legacy tables and safely quotes their names without changing any rows', async () => {
    const db = new Database(await SqlJsDriver.create(await loadSqlJs()));
    await db.execScript(
      'CREATE TABLE "legacy" (id TEXT, logged_reps INTEGER); CREATE TABLE "quoted""name" (value TEXT); PRAGMA user_version = 7;',
    );
    await db.run("INSERT INTO legacy VALUES ('logged', 5)");
    await db.run('INSERT INTO "quoted""name" VALUES (?)', ['kept']);
    const snapshot = await snapshotDatabase(db);
    expect(snapshot.schemaVersion).toBe(7);
    expect(snapshot.tables.legacy).toEqual([{ id: 'logged', logged_reps: 5 }]);
    expect(snapshot.tables['quoted"name']).toEqual([{ value: 'kept' }]);
    expect(await db.query('SELECT * FROM legacy')).toEqual(snapshot.tables.legacy);
  });
});
