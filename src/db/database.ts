import type { RunResult, SqlDriver, SqlExecutor, SqlParams, SqlRow } from './driver';
import { CASCADES } from './schema';

/** `'*'` means an unknown set of tables changed (e.g. after a script or data import). */
export type ChangeSet = ReadonlySet<string>;
export type ChangeListener = (tables: ChangeSet) => void;

export const ALL_TABLES = '*';

const WRITE_PATTERN =
  /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`[]?(\w+)/i;

/** Returns the tables a statement writes to, including tables reached by ON DELETE cascades. */
export function tablesWrittenBy(sql: string): string[] {
  const match = WRITE_PATTERN.exec(sql);
  if (!match?.[1]) return [];
  const root = match[1].toLowerCase();
  const tables = new Set<string>([root]);
  if (/^\s*DELETE/i.test(sql)) {
    const stack = [root];
    while (stack.length > 0) {
      const table = stack.pop()!;
      for (const dependent of CASCADES[table] ?? []) {
        if (!tables.has(dependent)) {
          tables.add(dependent);
          stack.push(dependent);
        }
      }
    }
  }
  return [...tables];
}

export class TransactionRollbackError extends AggregateError {
  constructor(cause: unknown, rollbackError: unknown) {
    super([cause, rollbackError], 'Transaction failed and the rollback also failed');
    this.name = 'TransactionRollbackError';
  }
}

/**
 * Serialized access to a SQLite driver with change notifications.
 *
 * All operations are queued so a transaction never interleaves with other statements on the same
 * connection. Code running inside `transaction()` must use the provided executor; calling the
 * outer `Database` from inside a transaction would wait for the transaction itself and deadlock.
 */
export class Database implements SqlExecutor {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<ChangeListener>();

  constructor(readonly driver: SqlDriver) {}

  query<T extends object = SqlRow>(sql: string, params?: SqlParams): Promise<T[]> {
    return this.enqueue(() => this.driver.query<T>(sql, params));
  }

  run(sql: string, params?: SqlParams): Promise<RunResult> {
    return this.enqueue(async () => {
      const result = await this.driver.run(sql, params);
      this.emit(new Set(tablesWrittenBy(sql)));
      return result;
    });
  }

  execScript(sql: string): Promise<void> {
    return this.enqueue(async () => {
      await this.driver.execScript(sql);
      this.emit(new Set([ALL_TABLES]));
    });
  }

  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const touched = new Set<string>();
      const tx: SqlExecutor = {
        run: (sql, params) => {
          for (const table of tablesWrittenBy(sql)) touched.add(table);
          return this.driver.run(sql, params);
        },
        query: (sql, params) => this.driver.query(sql, params),
        execScript: (sql) => {
          touched.add(ALL_TABLES);
          return this.driver.execScript(sql);
        },
        // Nested transactions join the outer one; a failure rolls back everything.
        transaction: (nested) => nested(tx),
      };
      await this.driver.begin();
      let result: T;
      try {
        result = await work(tx);
      } catch (error) {
        try {
          await this.driver.rollback();
        } catch (rollbackError) {
          throw new TransactionRollbackError(error, rollbackError);
        }
        throw error;
      }
      await this.driver.commit();
      this.emit(touched);
      return result;
    });
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Notifies listeners that data changed outside of `run`/`transaction` (e.g. a restore). */
  notifyAll(): void {
    this.emit(new Set([ALL_TABLES]));
  }

  close(): Promise<void> {
    return this.enqueue(() => this.driver.close());
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    // Keep the queue alive after failures; the caller still receives the rejection.
    this.queue = result.catch(() => undefined);
    return result;
  }

  private emit(tables: ChangeSet): void {
    if (tables.size === 0) return;
    for (const listener of this.listeners) {
      try {
        listener(tables);
      } catch (error) {
        // A faulty listener must not turn a committed write into a rejected call; report the
        // error asynchronously, as DOM event dispatch does.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
}
