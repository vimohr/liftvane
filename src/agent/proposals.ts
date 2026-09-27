import { z } from 'zod';
import type { Database } from '@/db/database';
import type { SqlExecutor } from '@/db/driver';
import { ConflictError, NotFoundError, ValidationError } from '@/db/errors';
import { getProposal, resolveProposal } from '@/db/repositories/coach';
import {
  getProgramExercise,
  updateProgramExercise,
  type ProgramExercisePatch,
} from '@/db/repositories/programs';
import {
  getActiveWorkoutId,
  getWorkoutDetail,
  updateWorkoutExerciseTargetWeight,
} from '@/db/repositories/workouts';
import type { CoachProposal } from '@/types/domain';

/** Program-exercise fields a coach proposal may change. Loads are kg. */
export const targetFieldsSchema = z
  .object({
    targetWeight: z.number().min(0).max(1000).nullable(),
    targetSets: z.number().int().min(1).max(20),
    minReps: z.number().int().min(1).max(100),
    maxReps: z.number().int().min(1).max(100),
    targetRir: z.number().min(0).max(10).nullable(),
    restSeconds: z.number().int().min(0).max(1800).nullable(),
  })
  .partial();

export type TargetFields = z.infer<typeof targetFieldsSchema>;

export const updateProgramExercisePayloadSchema = z.object({
  programExerciseId: z.string(),
  exerciseName: z.string(),
  dayName: z.string(),
  before: targetFieldsSchema,
  after: targetFieldsSchema,
});

export const replaceProgramExercisePayloadSchema = z.object({
  programExerciseId: z.string(),
  dayName: z.string(),
  fromExerciseId: z.string(),
  fromName: z.string(),
  toExerciseId: z.string(),
  toName: z.string(),
});

export type UpdateProgramExercisePayload = z.infer<typeof updateProgramExercisePayloadSchema>;
export type ReplaceProgramExercisePayload = z.infer<typeof replaceProgramExercisePayloadSchema>;

export const PROPOSAL_KINDS = {
  updateProgramExercise: 'update_program_exercise',
  replaceProgramExercise: 'replace_program_exercise',
} as const;

export type ParsedProposal =
  | { kind: typeof PROPOSAL_KINDS.updateProgramExercise; payload: UpdateProgramExercisePayload }
  | { kind: typeof PROPOSAL_KINDS.replaceProgramExercise; payload: ReplaceProgramExercisePayload };

export function parseProposal(proposal: Pick<CoachProposal, 'kind' | 'payload'>): ParsedProposal {
  switch (proposal.kind) {
    case PROPOSAL_KINDS.updateProgramExercise:
      return {
        kind: proposal.kind,
        payload: updateProgramExercisePayloadSchema.parse(proposal.payload),
      };
    case PROPOSAL_KINDS.replaceProgramExercise:
      return {
        kind: proposal.kind,
        payload: replaceProgramExercisePayloadSchema.parse(proposal.payload),
      };
    default:
      throw new ValidationError(`Unknown proposal type: ${proposal.kind}`);
  }
}

const sameValue = (a: number | null | undefined, b: number | null | undefined) =>
  (a ?? null) === (b ?? null) ||
  (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6);

/** Thrown inside the apply transaction when the program changed after the proposal was made. */
class StaleProposalError extends Error {}

async function applyUpdate(tx: SqlExecutor, payload: UpdateProgramExercisePayload): Promise<void> {
  const current = await getProgramExercise(tx, payload.programExerciseId);
  for (const [field, before] of Object.entries(payload.before) as [
    keyof TargetFields,
    number | null,
  ][]) {
    if (!sameValue(current[field], before)) throw new StaleProposalError();
  }
  const patch: ProgramExercisePatch = { ...payload.after };
  await updateProgramExercise(tx, payload.programExerciseId, patch);
  if (payload.after.targetWeight !== undefined) {
    await syncActiveWorkoutTarget(tx, payload.programExerciseId, payload.after.targetWeight);
  }
}

async function applyReplace(
  tx: SqlExecutor,
  payload: ReplaceProgramExercisePayload,
): Promise<void> {
  const current = await getProgramExercise(tx, payload.programExerciseId);
  if (current.exerciseId !== payload.fromExerciseId) throw new StaleProposalError();
  // Loads do not transfer between exercises; the first session establishes the new target.
  await updateProgramExercise(tx, payload.programExerciseId, {
    exerciseId: payload.toExerciseId,
    targetWeight: null,
  });
}

/** Keeps the target of a workout in progress in step with an accepted load change. */
async function syncActiveWorkoutTarget(
  tx: SqlExecutor,
  programExerciseId: string,
  weightKg: number | null,
): Promise<void> {
  const activeId = await getActiveWorkoutId(tx);
  if (!activeId) return;
  const workout = await getWorkoutDetail(tx, activeId);
  for (const exercise of workout.exercises) {
    if (exercise.programExerciseId === programExerciseId) {
      await updateWorkoutExerciseTargetWeight(tx, exercise.id, weightKg);
    }
  }
}

export type AcceptOutcome = { status: 'accepted' } | { status: 'failed'; error: string };

/**
 * Applies a pending proposal with deterministic code. The change is refused (and the proposal
 * marked failed) when the program changed since the proposal was made.
 */
export async function acceptProposal(
  db: Database,
  proposalId: string,
  now = Date.now(),
): Promise<AcceptOutcome> {
  const proposal = await getProposal(db, proposalId);
  if (proposal.status !== 'pending')
    throw new ConflictError('This proposal has already been resolved.');
  const parsed = parseProposal(proposal);
  try {
    await db.transaction(async (tx) => {
      if (parsed.kind === PROPOSAL_KINDS.updateProgramExercise)
        await applyUpdate(tx, parsed.payload);
      else await applyReplace(tx, parsed.payload);
      await resolveProposal(tx, proposalId, 'accepted', { now });
    });
    return { status: 'accepted' };
  } catch (error) {
    let message: string;
    if (error instanceof StaleProposalError)
      message = 'The program changed after this suggestion. Ask the coach again.';
    else if (error instanceof NotFoundError) message = 'The program exercise no longer exists.';
    else if (error instanceof ValidationError) message = error.message;
    else throw error;
    await resolveProposal(db, proposalId, 'failed', { error: message, now });
    return { status: 'failed', error: message };
  }
}

export async function rejectProposal(
  db: Database,
  proposalId: string,
  now = Date.now(),
): Promise<void> {
  await resolveProposal(db, proposalId, 'rejected', { now });
}
