import { describe, expect, it } from 'vitest';
import {
  displayLoad,
  formatLoad,
  formatNumber,
  fromKg,
  roundTo,
  roundToStep,
  toKg,
} from '@/training/units';

describe('unit conversion', () => {
  it('round-trips pounds through kilograms', () => {
    const kg = toKg(225, 'lb');
    expect(kg).toBeCloseTo(102.0583, 4);
    expect(fromKg(kg, 'lb')).toBeCloseTo(225, 10);
    expect(displayLoad(kg, 'lb')).toBe(225);
  });

  it('is the identity for kilograms', () => {
    expect(toKg(82.5, 'kg')).toBe(82.5);
    expect(fromKg(82.5, 'kg')).toBe(82.5);
  });
});

describe('rounding and formatting', () => {
  it('rounds without floating-point artifacts', () => {
    expect(roundTo(82.49999999)).toBe(82.5);
    expect(roundTo(1.005, 2)).toBe(1.01);
  });

  it('rounds to a load step', () => {
    expect(roundToStep(72, 2.5)).toBe(72.5);
    expect(roundToStep(71, 2.5)).toBe(70);
    expect(roundToStep(73.3, 0)).toBe(73.3);
  });

  it('formats numbers and loads', () => {
    expect(formatNumber(82.5)).toBe('82.5');
    expect(formatNumber(80)).toBe('80');
    expect(formatLoad(80, 'kg')).toBe('80 kg');
    expect(formatLoad(null, 'kg')).toBe('–');
  });
});
