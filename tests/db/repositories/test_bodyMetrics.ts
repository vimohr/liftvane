import { describe, expect, it } from 'vitest';
import { ValidationError } from '@/db/errors';
import { addBodyweight, deleteBodyMetric, listBodyMetrics } from '@/db/repositories/bodyMetrics';
import { createTestDatabase, T0 } from '../../fixtures';

describe('body metrics repository', () => {
  it('stores bodyweight entries newest first and filters by time', async () => {
    const db = await createTestDatabase({ seed: false });
    const first = await addBodyweight(db, 81.5, T0 - 86_400_000 * 10);
    await addBodyweight(db, 80.9, T0);
    expect((await listBodyMetrics(db, 'bodyweight')).map((entry) => entry.value)).toEqual([
      80.9, 81.5,
    ]);
    expect(await listBodyMetrics(db, 'bodyweight', { since: T0 - 86_400_000 })).toHaveLength(1);
    await deleteBodyMetric(db, first);
    expect(await listBodyMetrics(db, 'bodyweight')).toHaveLength(1);
  });

  it('rejects implausible values', async () => {
    const db = await createTestDatabase({ seed: false });
    await expect(addBodyweight(db, 5)).rejects.toBeInstanceOf(ValidationError);
  });
});
