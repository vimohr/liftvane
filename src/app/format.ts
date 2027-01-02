import { formatNumber, fromKg, roundTo } from '@/training/units';
import type { AppSettings } from '@/types/settings';

export function weightLabel(valueKg: number | null | undefined, settings: AppSettings): string {
  if (valueKg === null || valueKg === undefined) return '–';
  return `${formatNumber(fromKg(valueKg, settings.units))} ${settings.units}`;
}

/** Display-unit number (no unit label) for inputs and compact tables. */
export function weightValue(valueKg: number | null | undefined, settings: AppSettings): string {
  if (valueKg === null || valueKg === undefined) return '';
  return formatNumber(fromKg(valueKg, settings.units));
}

/** Large volumes in compact form, e.g. 12 450 kg -> "12.5 t" or "27.4k lb". */
export function volumeLabel(value: number, unit: AppSettings['units']): string {
  if (unit === 'kg' && value >= 1000) return `${formatNumber(roundTo(value / 1000, 1))} t`;
  if (unit === 'lb' && value >= 10000) return `${formatNumber(roundTo(value / 1000, 1))}k lb`;
  return `${Math.round(value).toLocaleString()} ${unit}`;
}

/** Effort in the user's scale: RIR as stored, or RPE = 10 - RIR. */
export function effortValue(rir: number | null | undefined, settings: AppSettings): string {
  if (rir === null || rir === undefined) return '';
  return formatNumber(settings.effortScale === 'rpe' ? 10 - rir : rir, 1);
}

export function effortLabel(settings: AppSettings): 'RIR' | 'RPE' {
  return settings.effortScale === 'rpe' ? 'RPE' : 'RIR';
}

export function effortToRir(value: number, settings: AppSettings): number {
  return settings.effortScale === 'rpe' ? 10 - value : value;
}

/** Number typed by the user, with a decimal point or comma; null when empty. */
export function parseNumberInput(text: string): number | null | 'invalid' {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '') return null;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? value : 'invalid';
}

/** Working sets are numbered 1..n; warm-up sets are labelled W. */
export function setNumberLabels(sets: readonly { isWarmup: boolean }[]): string[] {
  let working = 0;
  return sets.map((set) => (set.isWarmup ? 'W' : String(++working)));
}

/** Compact "load×reps @effort"; an unloaded bodyweight set reads "BW×reps". */
export function setLabel(
  set: { weight: number | null; reps: number | null; rir: number | null },
  settings: AppSettings,
  { bodyweight = false }: { bodyweight?: boolean } = {},
): string {
  const weight =
    set.weight === null
      ? '–'
      : bodyweight && set.weight === 0
        ? 'BW'
        : formatNumber(fromKg(set.weight, settings.units));
  const effort = set.rir === null ? '' : ` @${effortValue(set.rir, settings)}`;
  return `${weight}×${set.reps ?? '–'}${effort}`;
}

const dayFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const longDayFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const shortDateFormatter = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

export function relativeDay(time: number, now = Date.now()): string {
  const start = (value: number) => {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((start(now) - start(time)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return `${days} days ago`;
  return dayFormatter.format(time);
}

export const formatDay = (time: number) => dayFormatter.format(time);
export const formatLongDay = (time: number) => longDayFormatter.format(time);
export const formatMonth = (time: number) => monthFormatter.format(time);
export const formatTime = (time: number) => timeFormatter.format(time);
export const formatShortDate = (time: number) => shortDateFormatter.format(time);

/** "1 set", "3 sets". */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** m:ss or h:mm:ss for running clocks. */
export function clockLabel(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

export function repRangeLabel(minReps: number, maxReps: number): string {
  return minReps === maxReps ? `${minReps}` : `${minReps}–${maxReps}`;
}

export function prescriptionLabel(
  target: { sets: number; minReps: number; maxReps: number; rir: number | null },
  settings: AppSettings,
): string {
  const effort =
    target.rir === null ? '' : ` · ${effortLabel(settings)} ${effortValue(target.rir, settings)}`;
  return `${target.sets} × ${repRangeLabel(target.minReps, target.maxReps)}${effort}`;
}

const MUSCLE_LABELS: Record<string, string> = {
  chest: 'Chest',
  lats: 'Lats',
  upper_back: 'Upper back',
  traps: 'Traps',
  lower_back: 'Lower back',
  front_delts: 'Front delts',
  side_delts: 'Side delts',
  rear_delts: 'Rear delts',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  abs: 'Abs',
  obliques: 'Obliques',
  glutes: 'Glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  adductors: 'Adductors',
  abductors: 'Abductors',
  calves: 'Calves',
};

export const muscleLabel = (muscle: string) => MUSCLE_LABELS[muscle] ?? muscle;

const EQUIPMENT_LABELS: Record<string, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  machine: 'Machine',
  cable: 'Cable',
  smith_machine: 'Smith machine',
  kettlebell: 'Kettlebell',
  bodyweight: 'Bodyweight',
  band: 'Band',
  other: 'Other',
};

export const equipmentLabel = (equipment: string) => EQUIPMENT_LABELS[equipment] ?? equipment;

const CATEGORY_LABELS: Record<string, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  legs: 'Legs',
  core: 'Core',
  full_body: 'Full body',
};

export const categoryLabel = (category: string) => CATEGORY_LABELS[category] ?? category;

/** Message for an error shown to the user. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
