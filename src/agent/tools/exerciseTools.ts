import { z } from 'zod';
import { listExercises, searchExercises } from '@/db/repositories/exercises';
import { getExerciseUsage } from '@/db/repositories/history';
import {
  getExerciseInsights,
  getWeeklyMuscleVolume,
  type ExerciseInsights,
} from '@/services/insights';
import { formatNumber, roundTo, sessionBestE1RM } from '@/training';
import { compactWorkingSets, isoDate, loadInUnit, resolveExercise } from './shared';
import { defineTool, type ToolContext } from './types';

const exerciseArg = z
  .string()
  .min(1)
  .max(100)
  .describe('Exercise name (e.g. "bench press") or exercise id');

async function insightsFor(reference: string, context: ToolContext) {
  const resolved = await resolveExercise(context.db, reference);
  const insights = await getExerciseInsights(context.db, resolved.exercise.id, context.settings, {
    now: context.now,
  });
  return { resolved, insights };
}

function matchInfo(name: string, alternatives: string[]) {
  return alternatives.length > 0
    ? { exercise: name, otherMatches: alternatives }
    : { exercise: name };
}

function recentSessions(insights: ExerciseInsights, count: number, context: ToolContext) {
  return insights.sessions.slice(0, count).map((session) => ({
    date: isoDate(session.date),
    workout: session.workoutName,
    sets: compactWorkingSets(session.sets),
    warmupSets: session.sets.filter((set) => set.isWarmup).length,
    bestE1rm: (() => {
      const value = sessionBestE1RM(session, context.settings.e1rmFormula);
      return value === null ? null : roundTo(value, 1);
    })(),
  }));
}

function progressionSlots(insights: ExerciseInsights, context: ToolContext) {
  return insights.slots.map((slot) => ({
    programExerciseId: slot.programExerciseId,
    prescription: `${slot.prescription.sets}x${slot.prescription.minReps}-${slot.prescription.maxReps}${slot.prescription.rir === null ? '' : ` @RIR ${slot.prescription.rir}`}`,
    targetLoad: loadInUnit(slot.targetWeightKg, context.settings),
    rule: slot.suggestion.ruleType,
    action: slot.suggestion.action,
    currentLoad: slot.suggestion.currentLoad,
    suggestedLoad: slot.suggestion.suggestedLoad,
    consecutiveSuccesses: slot.suggestion.consecutiveSuccesses,
    requiredSuccesses: slot.suggestion.requiredSuccesses,
    explanation: slot.suggestion.explanation,
  }));
}

export const searchExercisesTool = defineTool({
  name: 'search_exercises',
  description:
    'Find exercises in the library by name. Returns ids, equipment, muscles and how often each was trained.',
  permission: 'read',
  schema: z.object({ query: z.string().min(1).max(100).describe('Part of an exercise name') }),
  async execute({ query }, context) {
    const [exercises, usage] = await Promise.all([
      listExercises(context.db),
      getExerciseUsage(context.db),
    ]);
    const boost = new Map([...usage.values()].map((entry) => [entry.exerciseId, entry.sessions]));
    const matches = searchExercises(exercises, query, 8, boost);
    return {
      data: matches.map((exercise) => ({
        id: exercise.id,
        name: exercise.name,
        equipment: exercise.equipment,
        primaryMuscles: exercise.primaryMuscles,
        sessionsLogged: usage.get(exercise.id)?.sessions ?? 0,
      })),
      summary: `${matches.length} matches for "${query}"`,
    };
  },
});

export const getExerciseHistoryTool = defineTool({
  name: 'get_exercise_history',
  description:
    'Recent completed sessions of one exercise, newest first. Sets use "load x reps @RIR" notation.',
  permission: 'read',
  schema: z.object({
    exercise: exerciseArg,
    sessions: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(6)
      .describe('Number of recent sessions (default 6)'),
  }),
  async execute({ exercise, sessions }, context) {
    const { resolved, insights } = await insightsFor(exercise, context);
    return {
      data: {
        ...matchInfo(resolved.exercise.name, resolved.alternatives),
        unit: context.settings.units,
        totalSessionsLogged: insights.sessions.length,
        sessions: recentSessions(insights, sessions, context),
      },
      summary: `${resolved.exercise.name}: ${Math.min(sessions, insights.sessions.length)} sessions`,
    };
  },
});

export const getPersonalRecordsTool = defineTool({
  name: 'get_personal_records',
  description:
    'All-time records for one exercise: best estimated 1RM, heaviest set, most reps, best session volume and rep maxes.',
  permission: 'read',
  schema: z.object({ exercise: exerciseArg }),
  async execute({ exercise }, context) {
    const { resolved, insights } = await insightsFor(exercise, context);
    const { records } = insights;
    const entry = (record: typeof records.heaviestWeight) =>
      record
        ? {
            value: record.value,
            set: `${formatNumber(record.weight)}x${record.reps}`,
            date: isoDate(record.date),
          }
        : null;
    return {
      data: {
        ...matchInfo(resolved.exercise.name, resolved.alternatives),
        unit: context.settings.units,
        e1rmFormula: context.settings.e1rmFormula,
        bestE1rm: entry(records.bestE1RM),
        heaviestSet: entry(records.heaviestWeight),
        mostReps: entry(records.mostReps),
        bestSessionVolume: records.bestSessionVolume
          ? {
              value: roundTo(records.bestSessionVolume.value, 0),
              date: isoDate(records.bestSessionVolume.date),
            }
          : null,
        repMaxes: Object.fromEntries(records.repMaxes.map((max) => [`${max.reps}RM`, max.weight])),
      },
      summary: `${resolved.exercise.name}: records`,
    };
  },
});

export const getWeeklyVolumeTool = defineTool({
  name: 'get_weekly_volume',
  description:
    'Weekly training volume. With an exercise: working sets, reps and tonnage per week. Without: working sets per muscle group per week (secondary muscles count half).',
  permission: 'read',
  schema: z.object({
    exercise: exerciseArg.optional(),
    weeks: z
      .number()
      .int()
      .min(1)
      .max(26)
      .default(6)
      .describe('Number of weeks including the current one (default 6)'),
  }),
  async execute({ exercise, weeks }, context) {
    if (exercise) {
      const { resolved, insights } = await insightsFor(exercise, context);
      const rows = insights.weeklyVolume.slice(-weeks).map((week) => ({
        weekStart: isoDate(week.weekStart),
        sessions: week.sessions,
        workingSets: week.workingSets,
        totalReps: week.totalReps,
        tonnage: roundTo(week.tonnage, 0),
      }));
      return {
        data: {
          ...matchInfo(resolved.exercise.name, resolved.alternatives),
          unit: context.settings.units,
          weeks: rows,
        },
        summary: `${resolved.exercise.name}: ${rows.length} weeks of volume`,
      };
    }
    const volume = await getWeeklyMuscleVolume(context.db, context.settings, {
      weeks,
      now: context.now,
    });
    return {
      data: {
        note: 'Working sets per muscle; secondary muscles count 0.5 per set.',
        weeks: volume.map((week) => ({
          weekStart: isoDate(week.weekStart),
          setsPerMuscle: week.sets,
        })),
      },
      summary: `Muscle volume for ${weeks} weeks`,
    };
  },
});

export const getProgressionSuggestionTool = defineTool({
  name: 'get_progression_suggestion',
  description:
    'Deterministic progression decision from the app’s training engine for an exercise in the active program: whether to add load, hold or deload, with the reason. Use this instead of computing progressions yourself.',
  permission: 'read',
  schema: z.object({ exercise: exerciseArg }),
  async execute({ exercise }, context) {
    const { resolved, insights } = await insightsFor(exercise, context);
    const slots = progressionSlots(insights, context);
    return {
      data: {
        ...matchInfo(resolved.exercise.name, resolved.alternatives),
        unit: context.settings.units,
        inActiveProgram: slots.length > 0,
        slots,
        ...(slots.length === 0
          ? {
              note: 'This exercise is not part of the active program, so no progression rule applies.',
            }
          : {}),
      },
      summary: slots.length
        ? `${resolved.exercise.name}: ${slots.map((slot) => slot.action.replace('_', ' ')).join(', ')}`
        : `${resolved.exercise.name}: not in program`,
    };
  },
});

export const getExerciseReportTool = defineTool({
  name: 'get_exercise_report',
  description:
    'One-call overview of an exercise: last sessions, records, strength trend, frequency and the progression decision for each program slot. Prefer this for questions about a specific lift.',
  permission: 'read',
  schema: z.object({ exercise: exerciseArg }),
  async execute({ exercise }, context) {
    const { resolved, insights } = await insightsFor(exercise, context);
    const { records, trend } = insights;
    return {
      data: {
        ...matchInfo(resolved.exercise.name, resolved.alternatives),
        unit: context.settings.units,
        equipment: resolved.exercise.equipment,
        totalSessionsLogged: insights.sessions.length,
        daysSinceLastSession: insights.daysSinceLast,
        sessionsPerWeekLast4Weeks: insights.frequency.perWeek,
        recentSessions: recentSessions(insights, 4, context),
        records: {
          bestE1rm: records.bestE1RM?.value ?? null,
          heaviestLoad: records.heaviestWeight?.value ?? null,
          mostReps: records.mostReps?.value ?? null,
        },
        trend: {
          direction: trend.direction,
          e1rmPercentPerWeek: trend.percentPerWeek,
          changePercentOverWindow: trend.changePercent,
          sessionsInWindow: trend.points.length,
        },
        programSlots: progressionSlots(insights, context),
      },
      summary: `${resolved.exercise.name}: ${insights.sessions.length} sessions, trend ${trend.direction.replace('_', ' ')}`,
    };
  },
});
