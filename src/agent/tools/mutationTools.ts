import { z } from 'zod';
import { NotFoundError } from '@/db/errors';
import { createProposal, listProposals, resolveProposal } from '@/db/repositories/coach';
import {
  getActiveProgramId,
  getProgramDay,
  getProgramExerciseDetail,
  updateProgramExercise,
} from '@/db/repositories/programs';
import { formatNumber, fromKg, roundTo, toKg } from '@/training';
import type { ProgramExerciseDetail } from '@/types/domain';
import type { AppSettings } from '@/types/settings';
import { PROPOSAL_KINDS, type TargetFields, type UpdateProgramExercisePayload } from '../proposals';
import { resolveExercise } from './shared';
import { defineTool, ToolError, type ToolContext } from './types';

/** Largest relative load change the coach may propose in one step. */
export const MAX_LOAD_CHANGE = 0.15;

async function activeSlot(
  programExerciseId: string,
  context: ToolContext,
): Promise<{ slot: ProgramExerciseDetail; dayName: string }> {
  let slot: ProgramExerciseDetail;
  try {
    slot = await getProgramExerciseDetail(context.db, programExerciseId);
  } catch (error) {
    if (error instanceof NotFoundError) {
      throw new ToolError(
        `Unknown programExerciseId "${programExerciseId}". Call get_current_program to get valid ids.`,
      );
    }
    throw error;
  }
  const day = await getProgramDay(context.db, slot.programDayId);
  if (day.programId !== (await getActiveProgramId(context.db))) {
    throw new ToolError(
      'That exercise is not part of the active program; only the active program can be changed.',
    );
  }
  return { slot, dayName: day.name };
}

/** Marks earlier pending proposals for the same program exercise as superseded. */
async function supersede(programExerciseId: string, context: ToolContext): Promise<void> {
  const proposals = await listProposals(context.db, context.conversationId);
  for (const proposal of proposals) {
    const target = (proposal.payload as { programExerciseId?: unknown } | null)?.programExerciseId;
    if (proposal.status === 'pending' && target === programExerciseId) {
      await resolveProposal(context.db, proposal.id, 'superseded', { now: context.now });
    }
  }
}

function describeChange(
  field: keyof TargetFields,
  before: number | null,
  after: number | null,
  settings: AppSettings,
): string {
  const value = (number: number | null, unit = '') =>
    number === null ? 'none' : `${formatNumber(number, 2)}${unit}`;
  switch (field) {
    case 'targetWeight':
      return `load ${value(before === null ? null : fromKg(before, settings.units))} → ${value(after === null ? null : fromKg(after, settings.units))} ${settings.units}`;
    case 'targetSets':
      return `sets ${value(before)} → ${value(after)}`;
    case 'minReps':
      return `min reps ${value(before)} → ${value(after)}`;
    case 'maxReps':
      return `max reps ${value(before)} → ${value(after)}`;
    case 'targetRir':
      return `RIR ${value(before)} → ${value(after)}`;
    case 'restSeconds':
      return `rest ${value(before, ' s')} → ${value(after, ' s')}`;
  }
}

export const proposeProgramChangeTool = defineTool({
  name: 'propose_program_change',
  description:
    'Propose changing the prescription of one exercise in the active program (target load, sets, rep range, RIR or rest). Nothing changes until the user taps Accept. Load changes are limited to 15 % per step. Get programExerciseId from get_current_program or get_current_workout.',
  permission: 'confirm',
  schema: z.object({
    programExerciseId: z.string().min(1),
    targetLoad: z
      .number()
      .min(0)
      .max(1000)
      .optional()
      .describe("New target load in the user's unit"),
    sets: z.number().int().min(1).max(10).optional(),
    minReps: z.number().int().min(1).max(50).optional(),
    maxReps: z.number().int().min(1).max(50).optional(),
    targetRir: z.number().min(0).max(5).optional(),
    restSeconds: z.number().int().min(30).max(600).optional(),
    reason: z
      .string()
      .min(3)
      .max(400)
      .describe('Short justification shown to the user with the proposal'),
  }),
  async execute(args, context) {
    const { slot, dayName } = await activeSlot(args.programExerciseId, context);
    const { settings } = context;
    const requested: TargetFields = {
      targetWeight:
        args.targetLoad === undefined
          ? undefined
          : roundTo(toKg(args.targetLoad, settings.units), 4),
      targetSets: args.sets,
      minReps: args.minReps,
      maxReps: args.maxReps,
      targetRir: args.targetRir,
      restSeconds: args.restSeconds,
    };
    const before: TargetFields = {};
    const after: TargetFields = {};
    for (const [field, value] of Object.entries(requested) as [
      keyof TargetFields,
      number | undefined,
    ][]) {
      if (value === undefined) continue;
      const current = slot[field];
      if (current !== null && Math.abs(current - value) < 1e-6) continue;
      (before as Record<string, number | null>)[field] = current;
      (after as Record<string, number | null>)[field] = value;
    }
    if (Object.keys(after).length === 0) {
      throw new ToolError('No change: the proposed values match the current program.');
    }
    const minReps = after.minReps ?? slot.minReps;
    const maxReps = after.maxReps ?? slot.maxReps;
    if (minReps > maxReps)
      throw new ToolError(
        `Invalid rep range ${minReps}-${maxReps}: the minimum exceeds the maximum.`,
      );
    if (
      after.targetWeight !== undefined &&
      after.targetWeight !== null &&
      slot.targetWeight !== null &&
      slot.targetWeight > 0
    ) {
      const change = Math.abs(after.targetWeight - slot.targetWeight) / slot.targetWeight;
      if (change > MAX_LOAD_CHANGE + 1e-9) {
        throw new ToolError(
          `Load changes are limited to ${MAX_LOAD_CHANGE * 100} % per step (current ${formatNumber(fromKg(slot.targetWeight, settings.units))} ${settings.units}). Propose a smaller change.`,
        );
      }
    }
    await supersede(slot.id, context);
    const changes = (Object.keys(after) as (keyof TargetFields)[]).map((field) =>
      describeChange(field, before[field] ?? null, after[field] ?? null, settings),
    );
    const summary = `${slot.exercise.name} (${dayName}): ${changes.join('; ')}`;
    const payload: UpdateProgramExercisePayload = {
      programExerciseId: slot.id,
      exerciseName: slot.exercise.name,
      dayName,
      before,
      after,
    };
    const proposalId = await createProposal(
      context.db,
      {
        conversationId: context.conversationId,
        kind: PROPOSAL_KINDS.updateProgramExercise,
        payload,
        summary,
        reason: args.reason,
      },
      context.now,
    );
    context.proposalIds.push(proposalId);
    return {
      data: {
        proposalId,
        status: 'awaiting_user_approval',
        summary,
        instruction:
          'The user sees Accept and Reject buttons. Do not say the change has been applied.',
      },
      summary: `Proposed: ${summary}`,
    };
  },
});

export const proposeExerciseSwapTool = defineTool({
  name: 'propose_exercise_swap',
  description:
    'Propose replacing an exercise in the active program with another exercise (e.g. for equipment or preference). The prescription is kept and the target load resets. Nothing changes until the user accepts.',
  permission: 'confirm',
  schema: z.object({
    programExerciseId: z.string().min(1),
    newExercise: z.string().min(1).max(100).describe('Name or id of the replacement exercise'),
    reason: z.string().min(3).max(400),
  }),
  async execute(args, context) {
    const { slot, dayName } = await activeSlot(args.programExerciseId, context);
    const { exercise: replacement } = await resolveExercise(context.db, args.newExercise);
    if (replacement.id === slot.exerciseId)
      throw new ToolError(`${slot.exercise.name} is already in that slot.`);
    await supersede(slot.id, context);
    const summary = `${dayName}: ${slot.exercise.name} → ${replacement.name} (target load resets)`;
    const proposalId = await createProposal(
      context.db,
      {
        conversationId: context.conversationId,
        kind: PROPOSAL_KINDS.replaceProgramExercise,
        payload: {
          programExerciseId: slot.id,
          dayName,
          fromExerciseId: slot.exerciseId,
          fromName: slot.exercise.name,
          toExerciseId: replacement.id,
          toName: replacement.name,
        },
        summary,
        reason: args.reason,
      },
      context.now,
    );
    context.proposalIds.push(proposalId);
    return {
      data: {
        proposalId,
        status: 'awaiting_user_approval',
        summary,
        instruction: 'Do not say the swap has been applied.',
      },
      summary: `Proposed: ${summary}`,
    };
  },
});

export const addCoachNoteTool = defineTool({
  name: 'add_coach_note',
  description:
    'Attach a short coaching cue (max 200 characters) to an exercise in the active program; it is shown during workouts. Applied immediately; replaces any previous coach note on that exercise.',
  permission: 'auto',
  schema: z.object({
    programExerciseId: z.string().min(1),
    note: z.string().min(3).max(200),
  }),
  async execute(args, context) {
    const { slot } = await activeSlot(args.programExerciseId, context);
    await updateProgramExercise(context.db, slot.id, { coachNote: args.note.trim() }, context.now);
    return {
      data: { applied: true, exercise: slot.exercise.name },
      summary: `Added a note to ${slot.exercise.name}`,
    };
  },
});
