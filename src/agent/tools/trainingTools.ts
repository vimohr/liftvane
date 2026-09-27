import { z } from 'zod';
import { listBodyMetrics } from '@/db/repositories/bodyMetrics';
import { listExercises } from '@/db/repositories/exercises';
import { getMuscleSessions } from '@/db/repositories/history';
import { getActiveProgramDetail, getNextProgramDay } from '@/db/repositories/programs';
import {
  getActiveWorkoutId,
  getWorkoutDetail,
  listWorkoutSummaries,
} from '@/db/repositories/workouts';
import { evaluateSlotProgression, getRecentPRs, toDisplaySessions } from '@/services/insights';
import { calculateMuscleSetVolume, DAY_MS, formatNumber, fromKg, roundTo } from '@/training';
import {
  compactSet,
  compactWorkingSets,
  isoDate,
  loadInUnit,
  prescription,
  ruleText,
} from './shared';
import { defineTool } from './types';

export const getTrainingSummaryTool = defineTool({
  name: 'get_training_summary',
  description:
    'Compact overview of recent training: workouts per week, total working sets, most-trained exercises, average weekly sets per muscle, recent personal records, and the active program.',
  permission: 'read',
  schema: z.object({
    days: z
      .number()
      .int()
      .min(7)
      .max(180)
      .default(28)
      .describe('Look-back window in days (default 28)'),
  }),
  async execute({ days }, context) {
    const { db, settings, now } = context;
    const since = now - days * DAY_MS;
    const [workouts, sessions, prs, program, exercises] = await Promise.all([
      listWorkoutSummaries(db, { since, limit: 500 }),
      getMuscleSessions(db, { since }),
      getRecentPRs(db, settings, { days, now }),
      getActiveProgramDetail(db),
      listExercises(db, { includeArchived: true }),
    ]);
    const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
    const displaySessions = toDisplaySessions(sessions, settings);
    const byExercise = new Map<string, { name: string; sessions: number; sets: number }>();
    for (const session of displaySessions) {
      const entry = byExercise.get(session.exerciseId) ?? {
        name: names.get(session.exerciseId) ?? session.exerciseId,
        sessions: 0,
        sets: 0,
      };
      entry.sessions += 1;
      entry.sets += session.sets.filter((set) => !set.isWarmup && set.reps > 0).length;
      byExercise.set(session.exerciseId, entry);
    }
    const muscleTotals = calculateMuscleSetVolume(displaySessions);
    const weeks = days / 7;
    const workingSets = [...byExercise.values()].reduce((sum, entry) => sum + entry.sets, 0);
    return {
      data: {
        windowDays: days,
        unit: settings.units,
        workouts: workouts.length,
        workoutsPerWeek: roundTo(workouts.length / weeks, 1),
        totalWorkingSets: workingSets,
        lastWorkout: workouts[0]
          ? { date: isoDate(workouts[0].startedAt), name: workouts[0].name }
          : null,
        mostTrainedExercises: [...byExercise.entries()]
          .sort(([, a], [, b]) => b.sets - a.sets)
          .slice(0, 8)
          .map(([, entry]) => ({
            exercise: entry.name,
            sessions: entry.sessions,
            workingSets: entry.sets,
          })),
        averageWeeklySetsPerMuscle: Object.fromEntries(
          Object.entries(muscleTotals)
            .sort(([, a], [, b]) => b - a)
            .map(([muscle, sets]) => [muscle, roundTo(sets / weeks, 1)]),
        ),
        recentPersonalRecords: prs.slice(0, 8).map((pr) => ({
          exercise: pr.exerciseName,
          date: isoDate(pr.date),
          set: `${formatNumber(pr.weight)}x${pr.reps}`,
          types: pr.types,
        })),
        activeProgram: program
          ? {
              name: program.name,
              daysInRotation: program.days.length,
              days: program.days.map((day) => day.name),
            }
          : null,
      },
      summary: `${workouts.length} workouts in ${days} days`,
    };
  },
});

export const getRecentWorkoutsTool = defineTool({
  name: 'get_recent_workouts',
  description:
    'Completed workouts in the last N days (newest first, at most 10) with the working sets of each exercise.',
  permission: 'read',
  schema: z.object({
    days: z
      .number()
      .int()
      .min(1)
      .max(90)
      .default(14)
      .describe('Look-back window in days (default 14)'),
  }),
  async execute({ days }, context) {
    const { db, settings, now } = context;
    const summaries = await listWorkoutSummaries(db, { since: now - days * DAY_MS, limit: 10 });
    const workouts = [];
    for (const summary of summaries) {
      const detail = await getWorkoutDetail(db, summary.id);
      workouts.push({
        date: isoDate(detail.startedAt),
        name: detail.name,
        durationMinutes:
          detail.completedAt === null
            ? null
            : Math.round((detail.completedAt - detail.startedAt) / 60_000),
        exercises: detail.exercises.map((exercise) => ({
          exercise: exercise.exercise.name,
          sets: compactWorkingSets(
            exercise.sets.map((set) => ({
              weight: loadInUnit(set.weight, settings) ?? 0,
              reps: set.reps ?? 0,
              rir: set.rir,
              isWarmup: set.isWarmup,
            })),
          ),
        })),
        notes: detail.notes || undefined,
      });
    }
    return {
      data: { unit: settings.units, windowDays: days, workouts },
      summary: `${workouts.length} workouts in ${days} days`,
    };
  },
});

export const getCurrentWorkoutTool = defineTool({
  name: 'get_current_workout',
  description:
    'The workout in progress (targets, completed and pending sets). If none is in progress, returns the next planned program day with each exercise’s progression decision.',
  permission: 'read',
  schema: z.object({}),
  async execute(_args, context) {
    const { db, settings, now } = context;
    const activeId = await getActiveWorkoutId(db);
    if (activeId) {
      const workout = await getWorkoutDetail(db, activeId);
      return {
        data: {
          status: 'in_progress',
          unit: settings.units,
          name: workout.name,
          startedMinutesAgo: Math.round((now - workout.startedAt) / 60_000),
          exercises: workout.exercises.map((exercise) => ({
            exercise: exercise.exercise.name,
            programExerciseId: exercise.programExerciseId,
            target: exercise.target
              ? `${exercise.target.sets}x${exercise.target.minReps}-${exercise.target.maxReps}${exercise.target.rir === null ? '' : ` @RIR ${exercise.target.rir}`}`
              : null,
            targetLoad: loadInUnit(exercise.target?.weight ?? null, settings),
            completedSets: exercise.sets
              .filter((set) => set.completedAt !== null)
              .map((set) =>
                compactSet({
                  weight: loadInUnit(set.weight, settings) ?? 0,
                  reps: set.reps ?? 0,
                  rir: set.rir,
                  isWarmup: set.isWarmup,
                }),
              ),
            pendingSets: exercise.sets.filter((set) => set.completedAt === null).length,
          })),
        },
        summary: `In progress: ${workout.name}`,
      };
    }
    const program = await getActiveProgramDetail(db);
    const day = program ? await getNextProgramDay(db, program) : null;
    if (!program || !day) {
      return {
        data: { status: 'none', note: 'No workout in progress and no active program.' },
        summary: 'No workout planned',
      };
    }
    const exercises = [];
    for (const slot of day.exercises) {
      const progression = await evaluateSlotProgression(db, slot, settings);
      exercises.push({
        exercise: slot.exercise.name,
        programExerciseId: slot.id,
        prescription: prescription(slot),
        targetLoad: loadInUnit(slot.targetWeight, settings),
        progression: {
          action: progression.suggestion.action,
          suggestedLoad: progression.suggestion.suggestedLoad,
          explanation: progression.suggestion.explanation,
        },
      });
    }
    return {
      data: {
        status: 'not_started',
        unit: settings.units,
        program: program.name,
        nextDay: day.name,
        exercises,
      },
      summary: `Next: ${day.name}`,
    };
  },
});

export const getCurrentProgramTool = defineTool({
  name: 'get_current_program',
  description:
    'The active training program: days, exercises with programExerciseId, prescriptions, target loads, progression rules and notes. Needed before proposing program changes.',
  permission: 'read',
  schema: z.object({}),
  async execute(_args, context) {
    const { db, settings } = context;
    const program = await getActiveProgramDetail(db);
    if (!program)
      return {
        data: { status: 'none', note: 'The user has no active program.' },
        summary: 'No active program',
      };
    return {
      data: {
        name: program.name,
        description: program.description,
        unit: settings.units,
        days: program.days.map((day) => ({
          day: day.name,
          exercises: day.exercises.map((slot) => ({
            programExerciseId: slot.id,
            exercise: slot.exercise.name,
            prescription: prescription(slot),
            targetLoad: loadInUnit(slot.targetWeight, settings),
            restSeconds: slot.restSeconds ?? settings.defaultRestSeconds,
            rule: ruleText(slot, settings),
            notes: slot.notes || undefined,
            coachNote: slot.coachNote || undefined,
          })),
        })),
      },
      summary: `${program.name}: ${program.days.length} days`,
    };
  },
});

export const getAthleteProfileTool = defineTool({
  name: 'get_athlete_profile',
  description:
    'The user’s stated goal and experience, preferred units and effort scale, and bodyweight trend if logged.',
  permission: 'read',
  schema: z.object({}),
  async execute(_args, context) {
    const { db, settings, now } = context;
    const weights = await listBodyMetrics(db, 'bodyweight', {
      since: now - 90 * DAY_MS,
      limit: 200,
    });
    const latest = weights[0];
    const monthAgo = weights.find((entry) => entry.recordedAt <= now - 28 * DAY_MS);
    return {
      data: {
        goal: settings.profile.goal || null,
        experience: settings.profile.experience,
        unit: settings.units,
        effortScale: settings.effortScale,
        bodyweight: latest
          ? {
              latest: roundTo(fromKg(latest.value, settings.units), 1),
              date: isoDate(latest.recordedAt),
              changeOver4Weeks: monthAgo
                ? roundTo(fromKg(latest.value - monthAgo.value, settings.units), 1)
                : null,
            }
          : null,
      },
      summary: 'Profile and bodyweight',
    };
  },
});
