import { describe, expect, it } from 'vitest';
import { exportBackup, restoreBackup } from '@/db/backup';
import { ValidationError } from '@/db/errors';
import { addBodyweight, listBodyMetrics } from '@/db/repositories/bodyMetrics';
import { createProgramFromTemplate, getActiveProgramDetail } from '@/db/repositories/programs';
import { getSettings, updateSettings } from '@/db/repositories/settings';
import { PROGRAM_TEMPLATES } from '@/db/seed/templates';
import { createTestDatabase, T0 } from '../fixtures';

describe('backup', () => {
  it('round-trips all data through JSON', async () => {
    const source = await createTestDatabase();
    await createProgramFromTemplate(source, PROGRAM_TEMPLATES[0]!, { now: T0 });
    await updateSettings(source, { units: 'lb' });
    await addBodyweight(source, 82.4, T0);
    const backup = JSON.parse(JSON.stringify(await exportBackup(source, { now: T0 })));

    const target = await createTestDatabase({ seed: false });
    await restoreBackup(target, backup);
    expect((await getActiveProgramDetail(target))?.days).toHaveLength(4);
    expect((await getSettings(target)).units).toBe('lb');
    expect((await listBodyMetrics(target, 'bodyweight'))[0]?.value).toBe(82.4);
  });

  it('can leave out coach history', async () => {
    const db = await createTestDatabase({ seed: false });
    const backup = await exportBackup(db, { includeCoachHistory: false });
    expect(Object.keys(backup.tables)).not.toContain('coach_messages');
  });

  it('rejects foreign files, unknown tables and unknown columns', async () => {
    const db = await createTestDatabase({ seed: false });
    const valid = await exportBackup(db);
    await expect(restoreBackup(db, { hello: 'world' })).rejects.toBeInstanceOf(ValidationError);
    await expect(
      restoreBackup(db, { ...valid, tables: { ...valid.tables, evil: [] } }),
    ).rejects.toThrow(/unknown table/);
    await expect(
      restoreBackup(db, {
        ...valid,
        tables: {
          ...valid.tables,
          settings: [{ key: 'a', value: '1', updated_at: 1, 'x); DROP TABLE sets; --': 1 }],
        },
      }),
    ).rejects.toThrow(/unknown column/);
  });
});
