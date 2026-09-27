import { describe, expect, it } from 'vitest';
import {
  getExerciseHistoryTool,
  getExerciseReportTool,
  getPersonalRecordsTool,
  getProgressionSuggestionTool,
  getWeeklyVolumeTool,
  searchExercisesTool,
} from '@/agent/tools/exerciseTools';
import { ToolError } from '@/agent/tools/types';
import { coachFixture } from '../helpers';

describe('exercise tools', () => {
  it('resolves free-text names and returns compact history', async () => {
    const { context } = await coachFixture();
    const result = await getExerciseHistoryTool.execute(
      getExerciseHistoryTool.schema.parse({ exercise: 'bench', sessions: 3 }),
      context,
    );
    const data = result.data as {
      exercise: string;
      unit: string;
      sessions: { date: string; sets: string[] }[];
    };
    expect(data.exercise).toBe('Bench Press');
    expect(data.unit).toBe('kg');
    expect(data.sessions).toHaveLength(3);
    expect(data.sessions[0]!.sets[0]).toMatch(/^\d+(\.\d+)?x\d+@\d/);
    expect(data.sessions[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('reports unknown exercises as tool errors', async () => {
    const { context } = await coachFixture();
    await expect(
      getPersonalRecordsTool.execute({ exercise: 'zzzz qqq' }, context),
    ).rejects.toBeInstanceOf(ToolError);
  });

  it('returns the deterministic progression decision', async () => {
    const { context } = await coachFixture();
    const result = await getProgressionSuggestionTool.execute({ exercise: 'Bench Press' }, context);
    const data = result.data as {
      inActiveProgram: boolean;
      slots: { action: string; explanation: string; programExerciseId: string }[];
    };
    expect(data.inActiveProgram).toBe(true);
    expect(['increase_load', 'hold', 'deload']).toContain(data.slots[0]!.action);
    expect(data.slots[0]!.explanation.length).toBeGreaterThan(20);
    expect(data.slots[0]!.programExerciseId).toBeTruthy();
  });

  it('builds a one-call exercise report', async () => {
    const { context } = await coachFixture();
    const result = await getExerciseReportTool.execute({ exercise: 'squat' }, context);
    const data = result.data as {
      exercise: string;
      recentSessions: unknown[];
      trend: { direction: string };
      programSlots: unknown[];
    };
    expect(data.exercise).toBe('Back Squat');
    expect(data.recentSessions.length).toBeGreaterThan(0);
    expect(data.programSlots).toHaveLength(1);
    expect(result.summary).toContain('Back Squat');
  });

  it('reports weekly volume per exercise or per muscle', async () => {
    const { context } = await coachFixture();
    const perExercise = await getWeeklyVolumeTool.execute(
      getWeeklyVolumeTool.schema.parse({ exercise: 'deadlift', weeks: 4 }),
      context,
    );
    expect((perExercise.data as { weeks: unknown[] }).weeks).toHaveLength(4);
    const perMuscle = await getWeeklyVolumeTool.execute(
      getWeeklyVolumeTool.schema.parse({ weeks: 2 }),
      context,
    );
    const weeks = (perMuscle.data as { weeks: { setsPerMuscle: Record<string, number> }[] }).weeks;
    expect(weeks).toHaveLength(2);
    expect(Object.keys(weeks[0]!.setsPerMuscle).length).toBeGreaterThan(5);
  });

  it('searches the library with usage counts', async () => {
    const { context } = await coachFixture();
    const result = await searchExercisesTool.execute({ query: 'row' }, context);
    const matches = result.data as { name: string; sessionsLogged: number }[];
    expect(matches[0]!.sessionsLogged).toBeGreaterThan(0);
  });
});
