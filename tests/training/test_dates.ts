import { describe, expect, it } from 'vitest';
import {
  addDays,
  calendarDaysBetween,
  startOfDay,
  startOfWeek,
  toLocalDateString,
} from '@/training/dates';
import { localTime } from '../fixtures';

describe('date helpers', () => {
  it('finds the local start of day and week', () => {
    const wednesday = localTime('2026-09-23', 15);
    expect(toLocalDateString(startOfDay(wednesday))).toBe('2026-09-23');
    expect(toLocalDateString(startOfWeek(wednesday, 1))).toBe('2026-09-21');
    expect(toLocalDateString(startOfWeek(wednesday, 0))).toBe('2026-09-20');
  });

  it('adds calendar days and counts days between dates', () => {
    const start = localTime('2026-09-28', 9);
    expect(toLocalDateString(addDays(start, 5))).toBe('2026-10-03');
    expect(calendarDaysBetween(localTime('2026-09-01', 23), localTime('2026-09-02', 1))).toBe(1);
  });
});
