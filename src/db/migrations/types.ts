/**
 * A schema migration. Scripts run through the native SQLite plugin on devices, which constrains
 * their format:
 * - Android splits scripts on ";\n" and strips "--" comments line by line, so every statement must
 *   end with a semicolon followed by a newline, and string literals must not contain "--".
 * - iOS joins all lines before splitting when a script contains "DELETE FROM", so such scripts
 *   must not contain "--" comments.
 * `tests/db/migrations/test_index.ts` replays every migration the way Android does.
 */
export interface Migration {
  /** Target `PRAGMA user_version` after the migration; strictly increasing. */
  version: number;
  name: string;
  sql: string;
}
