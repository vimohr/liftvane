import type { SqlExecutor, SqlRow } from './driver';
import { getSchemaVersion } from './migrate';

export interface DatabaseSnapshot {
  format: 'liftvane-database-snapshot';
  version: 1;
  schemaVersion: number;
  createdAt: string;
  schema: { type: string; name: string; tbl_name: string; sql: string | null }[];
  tables: Record<string, SqlRow[]>;
}

/** Reads the existing schema rather than assuming the new app's tables already exist. */
export function snapshotDatabase(db: SqlExecutor): Promise<DatabaseSnapshot> {
  return db.transaction(async (tx) => {
    const schemaVersion = await getSchemaVersion(tx);
    const schema = await tx.query<DatabaseSnapshot['schema'][number]>(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    );
    const tables: Record<string, SqlRow[]> = {};
    for (const entry of schema) {
      if (entry.type !== 'table') continue;
      const identifier = `"${entry.name.replaceAll('"', '""')}"`;
      tables[entry.name] = await tx.query(`SELECT * FROM ${identifier}`);
    }
    return {
      format: 'liftvane-database-snapshot',
      version: 1,
      schemaVersion,
      createdAt: new Date().toISOString(),
      schema,
      tables,
    };
  });
}
