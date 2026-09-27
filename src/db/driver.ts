export type SqlValue = string | number | null;
export type SqlParams = readonly SqlValue[];
export type SqlRow = Record<string, SqlValue>;

export interface RunResult {
  changes: number;
}

/**
 * Statement executor shared by the database handle and by transaction scopes.
 *
 * Repository functions accept an executor rather than a concrete database so the same code runs
 * standalone or inside `Database.transaction`.
 */
export interface SqlExecutor {
  run(sql: string, params?: SqlParams): Promise<RunResult>;
  query<T extends object = SqlRow>(sql: string, params?: SqlParams): Promise<T[]>;
  /** Executes a parameterless script that may contain several statements. */
  execScript(sql: string): Promise<void>;
  /**
   * Runs `work` atomically. Inside an existing transaction the work joins the outer transaction,
   * so repository functions can require atomicity and still compose.
   */
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

/**
 * A single connection to one SQLite database.
 *
 * Implementations are not required to be safe under concurrent use; `Database` serializes all
 * access to a driver.
 */
export interface SqlDriver extends Omit<SqlExecutor, 'transaction'> {
  readonly name: string;
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
}
