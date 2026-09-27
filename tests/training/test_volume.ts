import { describe, expect, it } from 'vitest';
import {
  calculateMuscleSetVolume,
  calculateSessionVolume,
  calculateWeeklyVolume,
} from '@/training/volume';
import { localTime, session, set } from '../fixtures';

describe('calculateSessionVolume', () => {
  it('counts working sets, reps and tonnage while ignoring warm-ups and empty sets', () => {
    const volume = calculateSessionVolume(
      session('2026-09-01', [set(40, 10, null, true), set(80, 8, 2), set(80, 7, 1), set(80, 0)]),
    );
    expect(volume).toEqual({ workingSets: 2, totalReps: 15, tonnage: 1200 });
  });

  it('counts bodyweight sets without tonnage', () => {
    expect(calculateSessionVolume(session('2026-09-01', [set(0, 12), set(0, 10)]))).toEqual({
      workingSets: 2,
      totalReps: 22,
      tonnage: 0,
    });
  });
});

describe('calculateWeeklyVolume', () => {
  it('buckets sessions by Monday-based local weeks and keeps empty weeks', () => {
    const sessions = [
      session('2026-09-07', [set(100, 5), set(100, 5)]), // Monday, week of Sep 7
      session('2026-09-13', [set(100, 5)]), // Sunday, same week
      session('2026-09-21', [set(105, 5)]), // Monday, week of Sep 21
      session('2026-08-01', [set(90, 5)]), // outside the window
    ];
    const weeks = calculateWeeklyVolume(sessions, { now: localTime('2026-09-23'), weeks: 3 });
    expect(weeks.map((week) => new Date(week.weekStart).getDate())).toEqual([7, 14, 21]);
    expect(weeks.map((week) => week.workingSets)).toEqual([3, 0, 1]);
    expect(weeks.map((week) => week.sessions)).toEqual([2, 0, 1]);
    expect(weeks[0]!.tonnage).toBe(1500);
    expect(weeks[2]!.tonnage).toBe(525);
  });

  it('supports Sunday-based weeks', () => {
    const sessions = [session('2026-09-13', [set(100, 5)])]; // Sunday
    const weeks = calculateWeeklyVolume(sessions, {
      now: localTime('2026-09-14'),
      weeks: 1,
      weekStartsOn: 0,
    });
    expect(new Date(weeks[0]!.weekStart).getDay()).toBe(0);
    expect(weeks[0]!.workingSets).toBe(1);
  });
});

describe('calculateMuscleSetVolume', () => {
  it('counts primary muscles fully and secondary muscles at half weight', () => {
    const totals = calculateMuscleSetVolume([
      {
        ...session('2026-09-01', [set(80, 8), set(80, 8), set(80, 8)]),
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps', 'front_delts'],
      },
      {
        ...session('2026-09-02', [set(20, 12), set(20, 12)]),
        primaryMuscles: ['triceps'],
        secondaryMuscles: [],
      },
    ]);
    expect(totals).toEqual({ chest: 3, triceps: 3.5, front_delts: 1.5 });
  });
});
