import { initialMigration } from './001_initial';
import type { Migration } from './types';

export type { Migration } from './types';

/** Ordered list of schema migrations. Append new migrations; never edit released ones. */
export const MIGRATIONS: readonly Migration[] = [initialMigration];
