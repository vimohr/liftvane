import type { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import type { RunResult, SqlDriver, SqlParams, SqlRow } from '../driver';

/** Loads and stores the serialized database image, e.g. in IndexedDB. */
export interface SqlJsPersistence {
  load(): Promise<Uint8Array | null>;
  save(image: Uint8Array): Promise<void>;
}

export interface SqlJsDriverOptions {
  persistence?: SqlJsPersistence | null;
  /** Receives errors from background (debounced) saves. Explicit `flush()` calls throw instead. */
  onPersistError?: (error: unknown) => void;
}

const SAVE_DEBOUNCE_MS = 250;

/**
 * SQLite driver backed by sql.js (WebAssembly).
 *
 * Used for the web app and for tests. sql.js keeps the database in memory, so an optional
 * persistence adapter receives a full database image after writes (debounced).
 */
export class SqlJsDriver implements SqlDriver {
  readonly name = 'sql.js';
  private inTransaction = false;
  private dirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Chain of background saves; never rejects so later saves always run. */
  private saveChain: Promise<void> = Promise.resolve();
  private persistence: SqlJsPersistence | null;
  private readonly onPersistError: (error: unknown) => void;

  private constructor(
    private readonly db: SqlJsDatabase,
    options: SqlJsDriverOptions,
  ) {
    this.persistence = options.persistence ?? null;
    this.onPersistError =
      options.onPersistError ??
      ((error) => console.error('Failed to persist the browser database image', error));
    this.applyConnectionPragmas();
  }

  static async create(sql: SqlJsStatic, options: SqlJsDriverOptions = {}): Promise<SqlJsDriver> {
    const image = options.persistence ? await options.persistence.load() : null;
    const db = image ? new sql.Database(image) : new sql.Database();
    return new SqlJsDriver(db, options);
  }

  async run(sql: string, params: SqlParams = []): Promise<RunResult> {
    this.db.run(sql, [...params]);
    const changes = this.db.getRowsModified();
    this.markDirty();
    return { changes };
  }

  async query<T extends object = SqlRow>(sql: string, params: SqlParams = []): Promise<T[]> {
    const statement = this.db.prepare(sql);
    try {
      statement.bind([...params]);
      const rows: T[] = [];
      while (statement.step()) {
        rows.push(statement.getAsObject() as T);
      }
      return rows;
    } finally {
      statement.free();
    }
  }

  async execScript(sql: string): Promise<void> {
    this.db.exec(sql);
    this.markDirty();
  }

  async begin(): Promise<void> {
    this.db.run('BEGIN');
    this.inTransaction = true;
  }

  async commit(): Promise<void> {
    this.db.run('COMMIT');
    this.inTransaction = false;
    this.markDirty();
  }

  async rollback(): Promise<void> {
    this.db.run('ROLLBACK');
    this.inTransaction = false;
  }

  /** Writes pending changes to the persistence adapter now; throws if saving fails. */
  async flush(): Promise<void> {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await this.saveChain;
    if (this.dirty && !this.inTransaction) {
      await this.save();
    }
  }

  async close(): Promise<void> {
    await this.flush();
    this.db.close();
  }

  /** Stops saving for good and drops pending changes; the stored image now belongs to another window. */
  detach(): void {
    this.persistence = null;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  /** Returns the serialized database image. */
  exportImage(): Uint8Array {
    const image = this.db.export();
    // sql.js closes and reopens the database during export, which resets connection pragmas.
    this.applyConnectionPragmas();
    return image;
  }

  private applyConnectionPragmas(): void {
    this.db.run('PRAGMA foreign_keys = ON');
  }

  private markDirty(): void {
    if (!this.persistence) return;
    this.dirty = true;
    if (this.inTransaction || this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.inTransaction) {
        this.markDirty();
        return;
      }
      this.saveChain = this.saveChain.then(() => this.save()).catch(this.onPersistError);
    }, SAVE_DEBOUNCE_MS);
  }

  private async save(): Promise<void> {
    if (!this.persistence || !this.dirty) return;
    this.dirty = false;
    try {
      await this.persistence.save(this.exportImage());
    } catch (error) {
      this.dirty = true;
      throw error;
    }
  }
}
