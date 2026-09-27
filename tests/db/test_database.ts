import { describe, expect, it } from 'vitest';
import { ALL_TABLES, tablesWrittenBy, TransactionRollbackError } from '@/db/database';
import { createTestDatabase } from '../fixtures';

describe('tablesWrittenBy', () => {
  it('detects the written table', () => {
    expect(tablesWrittenBy('INSERT INTO sets (id) VALUES (?)')).toEqual(['sets']);
    expect(tablesWrittenBy('INSERT OR IGNORE INTO exercises VALUES (1)')).toEqual(['exercises']);
    expect(tablesWrittenBy('  update workouts SET name = ?')).toEqual(['workouts']);
    expect(tablesWrittenBy('SELECT * FROM sets')).toEqual([]);
  });

  it('follows ON DELETE cascades', () => {
    expect(new Set(tablesWrittenBy('DELETE FROM workouts WHERE id = ?'))).toEqual(
      new Set(['workouts', 'workout_exercises', 'sets']),
    );
    expect(new Set(tablesWrittenBy('DELETE FROM programs'))).toEqual(
      new Set([
        'programs',
        'program_days',
        'program_exercises',
        'workouts',
        'workout_exercises',
        'sets',
      ]),
    );
  });
});

describe('Database', () => {
  it('commits transactions and notifies listeners once with all touched tables', async () => {
    const db = await createTestDatabase({ seed: false });
    const events: string[][] = [];
    db.subscribe((tables) => events.push([...tables].sort()));
    await db.transaction(async (tx) => {
      await tx.run(
        "INSERT INTO body_metrics (id, type, value, recorded_at) VALUES ('a', 'bodyweight', 80, 1)",
      );
      await tx.run("INSERT INTO settings (key, value, updated_at) VALUES ('x', '1', 1)");
    });
    expect(events).toEqual([['body_metrics', 'settings']]);
    expect(await db.query('SELECT id FROM body_metrics')).toHaveLength(1);
  });

  it('rolls back on error without notifying listeners', async () => {
    const db = await createTestDatabase({ seed: false });
    let notified = false;
    db.subscribe(() => {
      notified = true;
    });
    await expect(
      db.transaction(async (tx) => {
        await tx.run(
          "INSERT INTO body_metrics (id, type, value, recorded_at) VALUES ('a', 'bodyweight', 80, 1)",
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query('SELECT id FROM body_metrics')).toHaveLength(0);
    expect(notified).toBe(false);
  });

  it('joins nested transactions into the outer transaction', async () => {
    const db = await createTestDatabase({ seed: false });
    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(async (inner) => {
          await inner.run(
            "INSERT INTO body_metrics (id, type, value, recorded_at) VALUES ('a', 'bodyweight', 80, 1)",
          );
        });
        throw new Error('outer failure');
      }),
    ).rejects.toThrow('outer failure');
    expect(await db.query('SELECT id FROM body_metrics')).toHaveLength(0);
  });

  it('serializes statements issued while a transaction is running', async () => {
    const db = await createTestDatabase({ seed: false });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transaction = db.transaction(async (tx) => {
      await tx.run(
        "INSERT INTO body_metrics (id, type, value, recorded_at) VALUES ('a', 'bodyweight', 80, 1)",
      );
      await gate;
      throw new Error('abort');
    });
    // Queued behind the transaction, so it must not see (or be rolled back with) its insert.
    const outside = db.run(
      "INSERT INTO body_metrics (id, type, value, recorded_at) VALUES ('b', 'bodyweight', 81, 2)",
    );
    release();
    await expect(transaction).rejects.toThrow('abort');
    await outside;
    expect(await db.query('SELECT id FROM body_metrics')).toEqual([{ id: 'b' }]);
  });

  it('keeps working after a failed statement', async () => {
    const db = await createTestDatabase({ seed: false });
    await expect(db.run('INSERT INTO nope VALUES (1)')).rejects.toThrow();
    expect(await db.query('SELECT 1 AS one')).toEqual([{ one: 1 }]);
  });

  it('reports scripts as changes to all tables', async () => {
    const db = await createTestDatabase({ seed: false });
    const events: string[][] = [];
    db.subscribe((tables) => events.push([...tables]));
    await db.execScript('CREATE TABLE t (x); INSERT INTO t VALUES (1);');
    expect(events).toEqual([[ALL_TABLES]]);
  });

  it('wraps rollback failures together with the original error', () => {
    const error = new TransactionRollbackError(new Error('a'), new Error('b'));
    expect(error.errors).toHaveLength(2);
  });
});
