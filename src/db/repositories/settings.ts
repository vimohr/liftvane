import { appSettingsSchema, DEFAULT_SETTINGS, type AppSettings } from '@/types/settings';
import type { SqlExecutor } from '../driver';
import { ValidationError } from '../errors';

const APP_SETTINGS_KEY = 'app';

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object | null
      ? DeepPartial<NonNullable<T[K]>> | Extract<T[K], null>
      : T[K];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    merged[key] = deepMerge(base[key], value);
  }
  return merged;
}

function deletePath(target: unknown, path: readonly PropertyKey[]): boolean {
  if (path.length === 0 || !isPlainObject(target)) return false;
  const [head, ...rest] = path;
  const key = String(head);
  if (rest.length === 0) {
    if (!(key in target)) return false;
    delete target[key];
    return true;
  }
  return deletePath(target[key], rest);
}

/**
 * Parses stored settings. Invalid fields (e.g. written by a buggy build) are reset to their
 * defaults instead of making the whole app unusable; the reset is reported as a warning.
 */
export function parseStoredSettings(raw: unknown): AppSettings {
  const candidate: unknown = structuredClone(raw);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const parsed = appSettingsSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
    const removed = parsed.error.issues.some((issue) => deletePath(candidate, issue.path));
    if (!removed) break;
    console.warn('Reset invalid stored settings fields to defaults', parsed.error.issues);
  }
  console.warn('Stored settings are unreadable; using defaults');
  return DEFAULT_SETTINGS;
}

export async function getSettings(exec: SqlExecutor): Promise<AppSettings> {
  const rows = await exec.query<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    APP_SETTINGS_KEY,
  ]);
  const row = rows[0];
  if (!row) return DEFAULT_SETTINGS;
  let raw: unknown;
  try {
    raw = JSON.parse(row.value);
  } catch (error) {
    console.warn('Stored settings contain invalid JSON; using defaults', error);
    return DEFAULT_SETTINGS;
  }
  return parseStoredSettings(raw);
}

/** Merges `patch` into the stored settings; throws ValidationError for invalid values. */
export async function updateSettings(
  exec: SqlExecutor,
  patch: DeepPartial<AppSettings>,
  now = Date.now(),
): Promise<AppSettings> {
  return exec.transaction(async (tx) => {
    const current = await getSettings(tx);
    const parsed = appSettingsSchema.safeParse(deepMerge(current, patch));
    if (!parsed.success) {
      throw new ValidationError(
        `Invalid settings: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`,
      );
    }
    await tx.run(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [APP_SETTINGS_KEY, JSON.stringify(parsed.data), now],
    );
    return parsed.data;
  });
}

/** Internal key-value metadata such as seed versions, stored alongside settings. */
export async function getMetaValue(exec: SqlExecutor, key: string): Promise<string | null> {
  const rows = await exec.query<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    key,
  ]);
  return rows[0]?.value ?? null;
}

export async function setMetaValue(
  exec: SqlExecutor,
  key: string,
  value: string,
  now = Date.now(),
): Promise<void> {
  await exec.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, now],
  );
}
