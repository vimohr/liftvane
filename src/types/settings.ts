import { z } from 'zod';
import type { Equipment } from './domain';

export const INCREMENT_CLASSES = ['barbell', 'dumbbell', 'machine', 'other'] as const;
export type IncrementClass = (typeof INCREMENT_CLASSES)[number];

const incrementsSchema = z.object({
  barbell: z.number().positive(),
  dumbbell: z.number().positive(),
  machine: z.number().positive(),
  other: z.number().positive(),
});

export const COACHING_STYLES = [
  'general',
  'hypertrophy',
  'powerlifting',
  'beginner',
  'minimalist',
] as const;
export type CoachingStyle = (typeof COACHING_STYLES)[number];

export const EXPERIENCE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const AUTO_FREE_MODEL = 'openrouter/free';

/** Days between backup reminders; 0 turns them off. */
export const BACKUP_REMINDER_INTERVALS = [1, 7, 14, 30, 0] as const;

export const aiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  provider: z.literal('openrouter').default('openrouter'),
  /** `auto_free` uses OpenRouter's free-model router; `manual` uses `model`. */
  modelMode: z.enum(['auto_free', 'manual']).default('auto_free'),
  model: z.string().max(200).default(''),
  coachingStyle: z.enum(COACHING_STYLES).default('general'),
  /** Show which tools the coach used under each answer. */
  showToolTrace: z.boolean().default(true),
});

export const profileSchema = z.object({
  goal: z.string().max(500).default(''),
  experience: z.enum(EXPERIENCE_LEVELS).nullable().default(null),
});

/**
 * Application settings, stored as one JSON document. Every field has a default so documents
 * written by older app versions parse without a migration.
 */
export const appSettingsSchema = z.object({
  units: z.enum(['kg', 'lb']).default('kg'),
  effortScale: z.enum(['rir', 'rpe']).default('rir'),
  increments: z
    .object({
      kg: incrementsSchema.default({ barbell: 2.5, dumbbell: 2, machine: 5, other: 2.5 }),
      lb: incrementsSchema.default({ barbell: 5, dumbbell: 5, machine: 10, other: 5 }),
    })
    .prefault({}),
  defaultRestSeconds: z.number().int().min(0).max(900).default(120),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).default(1),
  e1rmFormula: z.enum(['epley', 'brzycki']).default('epley'),
  backupReminderDays: z.literal(BACKUP_REMINDER_INTERVALS).default(7),
  ai: aiSettingsSchema.prefault({}),
  profile: profileSchema.prefault({}),
});

export type AppSettings = z.infer<typeof appSettingsSchema>;
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = appSettingsSchema.parse({});

export function incrementClassFor(equipment: Equipment): IncrementClass {
  switch (equipment) {
    case 'barbell':
    case 'smith_machine':
      return 'barbell';
    case 'dumbbell':
    case 'kettlebell':
      return 'dumbbell';
    case 'machine':
    case 'cable':
      return 'machine';
    case 'bodyweight':
    case 'band':
    case 'other':
      return 'other';
  }
}

/** The configured default load step for a piece of equipment, in the display unit. */
export function defaultIncrement(settings: AppSettings, equipment: Equipment): number {
  return settings.increments[settings.units][incrementClassFor(equipment)];
}

export function resolveModelId(ai: AiSettings): string {
  return ai.modelMode === 'manual' && ai.model.trim() !== '' ? ai.model.trim() : AUTO_FREE_MODEL;
}
