import type { z } from 'zod';
import type { SqlValue } from '../driver';
import { DataIntegrityError } from '../errors';

export function toBool(value: SqlValue | undefined): boolean {
  return value === 1 || value === '1';
}

export function fromBool(value: boolean): number {
  return value ? 1 : 0;
}

export function toNumberOrNull(value: SqlValue | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

export function toNumber(value: SqlValue | undefined): number {
  const number = toNumberOrNull(value);
  if (number === null) throw new DataIntegrityError(`Expected a number but found ${String(value)}`);
  return number;
}

export function toStringValue(value: SqlValue | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function toStringOrNull(value: SqlValue | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** Parses and validates a JSON column; throws DataIntegrityError with context on failure. */
export function parseJsonColumn<T>(
  value: SqlValue | undefined,
  schema: z.ZodType<T>,
  context: string,
): T {
  let raw: unknown;
  try {
    raw = JSON.parse(toStringValue(value));
  } catch (error) {
    throw new DataIntegrityError(`Invalid JSON in ${context}`, { cause: error });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new DataIntegrityError(`Invalid data in ${context}: ${parsed.error.message}`, {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

/** Builds `(?, ?, ?)` placeholder groups for multi-row inserts. */
export function placeholders(columns: number, rows = 1): string {
  const group = `(${Array.from({ length: columns }, () => '?').join(', ')})`;
  return Array.from({ length: rows }, () => group).join(', ');
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}
