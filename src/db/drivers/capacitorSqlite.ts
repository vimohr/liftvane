import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
} from '@capacitor-community/sqlite';
import type { RunResult, SqlDriver, SqlParams, SqlRow, SqlValue } from '../driver';

/**
 * Native SQLite driver for iOS and Android via @capacitor-community/sqlite.
 *
 * Every call passes `transaction = false` because the plugin otherwise wraps each statement in its
 * own BEGIN/COMMIT, which conflicts with the explicit transactions managed by `Database`.
 * Schema versions are managed by our own migrations (PRAGMA user_version); the plugin's upgrade
 * mechanism is not used.
 */
export class CapacitorSqliteDriver implements SqlDriver {
  readonly name = 'capacitor-sqlite';

  private constructor(
    private readonly sqlite: SQLiteConnection,
    private readonly connection: SQLiteDBConnection,
    private readonly databaseName: string,
  ) {}

  static async open(databaseName: string): Promise<CapacitorSqliteDriver> {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    // After a web-view reload the native side may still hold the connection.
    const consistent = (await sqlite.checkConnectionsConsistency()).result === true;
    const exists = (await sqlite.isConnection(databaseName, false)).result === true;
    const connection =
      consistent && exists
        ? await sqlite.retrieveConnection(databaseName, false)
        : await sqlite.createConnection(databaseName, false, 'no-encryption', 1, false);
    const isOpen = (await connection.isDBOpen()).result === true;
    if (!isOpen) {
      await connection.open();
    }
    return new CapacitorSqliteDriver(sqlite, connection, databaseName);
  }

  async run(sql: string, params: SqlParams = []): Promise<RunResult> {
    const result = await this.connection.run(sql, [...params], false);
    return { changes: result.changes?.changes ?? 0 };
  }

  async query<T extends object = SqlRow>(sql: string, params: SqlParams = []): Promise<T[]> {
    const result = await this.connection.query(sql, [...params]);
    const rows = (result.values ?? []) as Record<string, SqlValue | undefined>[];
    // iOS omits NULL columns from row objects; normalize them to null.
    return rows.map((row) => {
      const normalized: Record<string, SqlValue> = {};
      for (const [key, value] of Object.entries(row)) {
        normalized[key] = value ?? null;
      }
      return normalized as T;
    });
  }

  async execScript(sql: string): Promise<void> {
    await this.connection.execute(sql, false);
  }

  async begin(): Promise<void> {
    await this.connection.beginTransaction();
  }

  async commit(): Promise<void> {
    await this.connection.commitTransaction();
  }

  async rollback(): Promise<void> {
    await this.connection.rollbackTransaction();
  }

  async close(): Promise<void> {
    await this.sqlite.closeConnection(this.databaseName, false);
  }
}
