import { BODY_METRIC_TYPES, type BodyMetric, type BodyMetricType } from '@/types/domain';
import { z } from 'zod';
import type { SqlExecutor, SqlRow } from '../driver';
import { ValidationError } from '../errors';
import { newId } from '../ids';
import { toNumber, toStringValue } from './rows';

function mapBodyMetric(row: SqlRow): BodyMetric {
  return {
    id: toStringValue(row.id),
    type: z.enum(BODY_METRIC_TYPES).parse(row.type),
    value: toNumber(row.value),
    recordedAt: toNumber(row.recorded_at),
  };
}

/** Records a bodyweight entry in kg. */
export async function addBodyweight(
  exec: SqlExecutor,
  valueKg: number,
  recordedAt = Date.now(),
): Promise<string> {
  if (!(valueKg >= 20 && valueKg <= 400)) {
    throw new ValidationError('Bodyweight must be between 20 and 400 kg.');
  }
  const id = newId();
  await exec.run('INSERT INTO body_metrics (id, type, value, recorded_at) VALUES (?, ?, ?, ?)', [
    id,
    'bodyweight',
    valueKg,
    recordedAt,
  ]);
  return id;
}

export async function listBodyMetrics(
  exec: SqlExecutor,
  type: BodyMetricType,
  { since, limit = 500 }: { since?: number; limit?: number } = {},
): Promise<BodyMetric[]> {
  const rows = await exec.query(
    `SELECT id, type, value, recorded_at FROM body_metrics
     WHERE type = ? ${since === undefined ? '' : 'AND recorded_at >= ?'}
     ORDER BY recorded_at DESC LIMIT ?`,
    since === undefined ? [type, limit] : [type, since, limit],
  );
  return rows.map(mapBodyMetric);
}

export async function deleteBodyMetric(exec: SqlExecutor, id: string): Promise<void> {
  await exec.run('DELETE FROM body_metrics WHERE id = ?', [id]);
}
