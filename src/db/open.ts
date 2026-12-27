import { Capacitor } from '@capacitor/core';
import { Database } from './database';
import type { SqlDriver } from './driver';
import { migrate } from './migrate';
import { seedExercises } from './repositories/exercises';

export const DATABASE_NAME = 'liftvane';

export interface OpenedDatabase {
  db: Database;
  platform: string;
  /** Present on the web build: forces pending writes to IndexedDB. */
  flush?: () => Promise<void>;
}

async function openBrowserDriver(): Promise<{ driver: SqlDriver; flush: () => Promise<void> }> {
  const [
    { default: initSqlJs },
    { default: wasmUrl },
    { SqlJsDriver },
    { createIndexedDbPersistence },
  ] = await Promise.all([
    import('sql.js'),
    import('sql.js/dist/sql-wasm.wasm?url'),
    import('./drivers/sqljs'),
    import('./drivers/indexedDbPersistence'),
  ]);
  const sql = await initSqlJs({ locateFile: () => wasmUrl });
  const driver = await SqlJsDriver.create(sql, {
    persistence: createIndexedDbPersistence(DATABASE_NAME),
  });
  return { driver, flush: () => driver.flush() };
}

/**
 * Opens the app database for the current platform, applies migrations and seeds the built-in
 * exercise library. Native platforms use SQLite through Capacitor; the browser preview uses
 * sql.js persisted to IndexedDB.
 */
export async function openAppDatabase(
  options: {
    beforeSchemaUpgrade?: (db: Database, from: number, to: number) => Promise<void>;
  } = {},
): Promise<OpenedDatabase> {
  const platform = Capacitor.getPlatform();
  let db: Database;
  let flush: (() => Promise<void>) | undefined;
  if (Capacitor.isNativePlatform()) {
    const { CapacitorSqliteDriver } = await import('./drivers/capacitorSqlite');
    db = new Database(await CapacitorSqliteDriver.open(DATABASE_NAME));
  } else {
    const browser = await openBrowserDriver();
    db = new Database(browser.driver);
    flush = browser.flush;
  }
  await migrate(db, undefined, {
    beforeUpgrade: (from, to) => options.beforeSchemaUpgrade?.(db, from, to) ?? Promise.resolve(),
  });
  await seedExercises(db);
  return { db, platform, flush };
}
