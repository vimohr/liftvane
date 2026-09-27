export type WeightUnit = 'kg' | 'lb';

export const KG_PER_LB = 0.45359237;

/** Absolute tolerance for comparing loads that went through unit conversion. */
export const LOAD_EPSILON = 1e-6;

export function toKg(value: number, unit: WeightUnit): number {
  return unit === 'kg' ? value : value * KG_PER_LB;
}

export function fromKg(valueKg: number, unit: WeightUnit): number {
  return unit === 'kg' ? valueKg : valueKg / KG_PER_LB;
}

/** Rounds to a fixed number of decimals without binary floating-point artifacts such as 82.49999. */
export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Rounds `value` to the nearest multiple of `step`. */
export function roundToStep(value: number, step: number): number {
  if (!(step > 0)) return roundTo(value);
  return roundTo(Math.round(value / step) * step, 4);
}

/** Converts a stored kg value into the display unit, rounded for presentation. */
export function displayLoad(valueKg: number, unit: WeightUnit, decimals = 2): number {
  return roundTo(fromKg(valueKg, unit), decimals);
}

export function formatLoad(value: number | null | undefined, unit: WeightUnit): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  return `${formatNumber(value)} ${unit}`;
}

/** Formats a number with at most two decimals and no trailing zeros. */
export function formatNumber(value: number, maxDecimals = 2): string {
  return roundTo(value, maxDecimals).toString();
}
