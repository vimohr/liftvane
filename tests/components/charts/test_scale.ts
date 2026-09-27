import { describe, expect, it } from 'vitest';
import { linearScale, nearestIndex, niceTicks } from '@/components/charts/scale';

describe('niceTicks', () => {
  it('produces rounded steps covering the domain', () => {
    expect(niceTicks(83, 117)).toEqual([80, 90, 100, 110, 120]);
    expect(niceTicks(0, 7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(61.2, 63.9)).toEqual([61, 62, 63, 64]);
  });

  it('pads a flat domain', () => {
    const ticks = niceTicks(100, 100);
    expect(ticks[0]).toBeLessThan(100);
    expect(ticks.at(-1)).toBeGreaterThan(100);
  });
});

describe('scale helpers', () => {
  it('maps linearly and finds the nearest point', () => {
    const scale = linearScale([0, 10], [0, 100]);
    expect(scale(2.5)).toBe(25);
    expect(nearestIndex([0, 10, 20, 30], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20, 30], 16)).toBe(2);
    expect(nearestIndex([], 5)).toBe(-1);
  });
});
