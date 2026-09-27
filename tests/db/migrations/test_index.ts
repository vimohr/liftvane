import { describe, expect, it } from 'vitest';
import { Database } from '@/db/database';
import { SqlJsDriver } from '@/db/drivers/sqljs';
import { MIGRATIONS } from '@/db/migrations';
import { loadSqlJs } from '../../fixtures';

/** Reproduces UtilsSQLite.getStatementsArray of @capacitor-community/sqlite on Android. */
function androidStatements(script: string): string[] {
  return script
    .replace(/end;/g, 'END;')
    .split(';\n')
    .map((chunk) =>
      chunk
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          const comment = trimmed.indexOf('--');
          return comment > -1 ? trimmed.slice(0, comment) : trimmed;
        })
        .filter((line) => line.length > 0)
        .join(' '),
    )
    .filter((statement) => statement.trim().length > 0);
}

describe('migrations', () => {
  it('have strictly increasing versions', () => {
    const versions = MIGRATIONS.map((migration) => migration.version);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('produce the same schema when split like the Android plugin', async () => {
    const reference = new Database(await SqlJsDriver.create(await loadSqlJs()));
    const android = new Database(await SqlJsDriver.create(await loadSqlJs()));
    for (const migration of MIGRATIONS) {
      await reference.execScript(migration.sql);
      for (const statement of androidStatements(migration.sql)) {
        await android.run(statement.endsWith(';') ? statement : `${statement};`);
      }
    }
    const schema = (db: Database) =>
      db.query<{ type: string; name: string }>(
        "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
      );
    expect(await schema(android)).toEqual(await schema(reference));
    expect((await schema(reference)).length).toBeGreaterThan(20);
  });

  it('avoid patterns the iOS plugin rewrites', () => {
    for (const migration of MIGRATIONS) {
      if (/DELETE FROM/i.test(migration.sql)) expect(migration.sql).not.toContain('--');
    }
  });
});
