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
  /** Present on the web build: stops all further writes to IndexedDB. */
  detach?: () => void;
}

async function openBrowserDriver(
  onPersistError?: (error: unknown) => void,
): Promise<{ driver: SqlDriver; flush: () => Promise<void>; detach: () => void }> {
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
    onPersistError,
  });
  return { driver, flush: () => driver.flush(), detach: () => driver.detach() };
}

/**
 * Opens the app database for the current platform, applies migrations and seeds the built-in
 * exercise library. Native platforms use SQLite through Capacitor; the web app uses sql.js
 * persisted to IndexedDB.
 */
export async function openAppDatabase(
  options: {
    beforeSchemaUpgrade?: (db: Database, from: number, to: number) => Promise<void>;
    /** Web build: a background save failed, so the latest changes exist only in memory. */
    onPersistError?: (error: unknown) => void;
  } = {},
): Promise<OpenedDatabase> {
  const platform = Capacitor.getPlatform();
  let db: Database;
  let flush: OpenedDatabase['flush'];
  let detach: OpenedDatabase['detach'];
  if (Capacitor.isNativePlatform()) {
    const { CapacitorSqliteDriver } = await import('./drivers/capacitorSqlite');
    db = new Database(await CapacitorSqliteDriver.open(DATABASE_NAME));
  } else {
    const browser = await openBrowserDriver(options.onPersistError);
    db = new Database(browser.driver);
    ({ flush, detach } = browser);
  }
  await migrate(db, undefined, {
    beforeUpgrade: (from, to) => options.beforeSchemaUpgrade?.(db, from, to) ?? Promise.resolve(),
  });
  await seedExercises(db);
  return { db, platform, flush, detach };
}
