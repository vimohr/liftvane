import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from '@/db/errors';
import { getSettings, parseStoredSettings, updateSettings } from '@/db/repositories/settings';
import { DEFAULT_SETTINGS } from '@/types/settings';
import { createTestDatabase } from '../../fixtures';

describe('settings repository', () => {
  it('returns defaults before anything is stored', async () => {
    const db = await createTestDatabase({ seed: false });
    expect(await getSettings(db)).toEqual(DEFAULT_SETTINGS);
  });

  it('deep-merges updates and persists them', async () => {
    const db = await createTestDatabase({ seed: false });
    await updateSettings(db, { units: 'lb', ai: { enabled: true } });
    const settings = await getSettings(db);
    expect(settings.units).toBe('lb');
    expect(settings.ai.enabled).toBe(true);
    expect(settings.ai.coachingStyle).toBe('general');
    expect(settings.increments.lb.barbell).toBe(5);
  });

  it('rejects invalid values', async () => {
    const db = await createTestDatabase({ seed: false });
    await expect(updateSettings(db, { defaultRestSeconds: -5 })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('asks for a weekly backup when the stored settings predate the reminder', () => {
    expect(parseStoredSettings({ units: 'lb' })).toMatchObject({
      units: 'lb',
      backupReminderDays: 7,
    });
  });

  it('resets invalid stored fields to defaults instead of failing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const settings = parseStoredSettings({
      units: 'stone',
      defaultRestSeconds: 90,
      ai: { coachingStyle: 'yelling' },
    });
    expect(settings.units).toBe('kg');
    expect(settings.defaultRestSeconds).toBe(90);
    expect(settings.ai.coachingStyle).toBe('general');
    expect(warn).toHaveBeenCalled();
  });
});
