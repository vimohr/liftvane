import { describe, expect, it } from 'vitest';
import {
  getAthleteProfileTool,
  getCurrentProgramTool,
  getCurrentWorkoutTool,
  getRecentWorkoutsTool,
  getTrainingSummaryTool,
} from '@/agent/tools/trainingTools';
import { getActiveProgramDetail, getNextProgramDay } from '@/db/repositories/programs';
import { startProgramWorkout } from '@/db/repositories/workouts';
import { T0 } from '../../fixtures';
import { coachFixture } from '../helpers';

describe('training tools', () => {
  it('summarizes recent training', async () => {
    const { context } = await coachFixture();
    const result = await getTrainingSummaryTool.execute(
      getTrainingSummaryTool.schema.parse({}),
      context,
    );
    const data = result.data as {
      workouts: number;
      workoutsPerWeek: number;
      mostTrainedExercises: { exercise: string }[];
      averageWeeklySetsPerMuscle: Record<string, number>;
      activeProgram: { name: string };
    };
    expect(data.workouts).toBeGreaterThan(8);
    expect(data.workoutsPerWeek).toBeGreaterThan(2);
    expect(data.mostTrainedExercises[0]!.exercise).not.toMatch(/-/);
    expect(data.averageWeeklySetsPerMuscle.chest).toBeGreaterThan(0);
    expect(data.activeProgram.name).toBe('Upper / Lower');
  });

  it('lists recent workouts compactly', async () => {
    const { context } = await coachFixture();
    const result = await getRecentWorkoutsTool.execute({ days: 7 }, context);
    const data = result.data as { workouts: { exercises: { sets: string[] }[] }[] };
    expect(data.workouts.length).toBeGreaterThan(0);
    expect(data.workouts.length).toBeLessThanOrEqual(10);
    expect(data.workouts[0]!.exercises[0]!.sets.length).toBeGreaterThan(0);
  });

  it('describes the program with ids needed for proposals', async () => {
    const { context } = await coachFixture();
    const data = (await getCurrentProgramTool.execute({}, context)).data as {
      days: { exercises: { programExerciseId: string; rule: string }[] }[];
    };
    expect(data.days).toHaveLength(4);
    expect(data.days[0]!.exercises[0]!.programExerciseId).toBeTruthy();
    expect(data.days[0]!.exercises[0]!.rule).toContain('Double progression');
  });

  it('shows the next planned day or the workout in progress', async () => {
    const { db, context } = await coachFixture();
    const planned = (await getCurrentWorkoutTool.execute({}, context)).data as {
      status: string;
      exercises: { progression: { action: string } }[];
    };
    expect(planned.status).toBe('not_started');
    expect(planned.exercises[0]!.progression.action).toBeTruthy();

    const program = (await getActiveProgramDetail(db))!;
    const next = (await getNextProgramDay(db, program))!;
    await startProgramWorkout(db, next.id, { now: T0 });
    const active = (await getCurrentWorkoutTool.execute({}, context)).data as {
      status: string;
      name: string;
    };
    expect(active).toMatchObject({ status: 'in_progress', name: next.name });
  });

  it('returns the profile and bodyweight trend', async () => {
    const { context } = await coachFixture();
    const data = (await getAthleteProfileTool.execute({}, context)).data as {
      unit: string;
      bodyweight: { latest: number };
    };
    expect(data.unit).toBe('kg');
    expect(data.bodyweight.latest).toBeGreaterThan(70);
  });
});
