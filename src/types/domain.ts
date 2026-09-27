import type { ProgressionRule } from '@/training/types';

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'smith_machine',
  'kettlebell',
  'bodyweight',
  'band',
  'other',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const EXERCISE_CATEGORIES = [
  'chest',
  'back',
  'shoulders',
  'arms',
  'legs',
  'core',
  'full_body',
] as const;
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export const MECHANICS = ['compound', 'isolation'] as const;
export type Mechanic = (typeof MECHANICS)[number];

export const MUSCLES = [
  'chest',
  'lats',
  'upper_back',
  'traps',
  'lower_back',
  'front_delts',
  'side_delts',
  'rear_delts',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'abductors',
  'calves',
] as const;
export type Muscle = (typeof MUSCLES)[number];

export interface Exercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  mechanic: Mechanic;
  equipment: Equipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  isCustom: boolean;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Program {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProgramDay {
  id: string;
  programId: string;
  name: string;
  sortOrder: number;
}

/** A prescribed exercise slot. Loads are stored in kg. */
export interface ProgramExercise {
  id: string;
  programDayId: string;
  exerciseId: string;
  sortOrder: number;
  targetSets: number;
  minReps: number;
  maxReps: number;
  targetRir: number | null;
  targetWeight: number | null;
  restSeconds: number | null;
  progressionRule: ProgressionRule;
  notes: string;
  /** Short note written by the AI coach; shown during workouts. */
  coachNote: string;
}

export interface ProgramExerciseDetail extends ProgramExercise {
  exercise: Exercise;
}

export interface ProgramDayDetail extends ProgramDay {
  exercises: ProgramExerciseDetail[];
}

export interface ProgramDetail extends Program {
  days: ProgramDayDetail[];
}

export interface Workout {
  id: string;
  programDayId: string | null;
  name: string;
  startedAt: number;
  completedAt: number | null;
  notes: string;
}

/** Prescription copied from the program when the workout started. Loads in kg. */
export interface WorkoutTarget {
  sets: number;
  minReps: number;
  maxReps: number;
  rir: number | null;
  weight: number | null;
}

export interface WorkoutExercise {
  id: string;
  workoutId: string;
  exerciseId: string;
  programExerciseId: string | null;
  sortOrder: number;
  notes: string;
  target: WorkoutTarget | null;
  restSeconds: number | null;
}

/** A logged or planned set. Loads in kg; `completedAt` is null until the set is done. */
export interface WorkoutSet {
  id: string;
  workoutExerciseId: string;
  setNumber: number;
  weight: number | null;
  reps: number | null;
  rir: number | null;
  isWarmup: boolean;
  completedAt: number | null;
  notes: string;
}

export interface WorkoutExerciseDetail extends WorkoutExercise {
  exercise: Exercise;
  sets: WorkoutSet[];
}

export interface WorkoutDetail extends Workout {
  programDayName: string | null;
  programName: string | null;
  exercises: WorkoutExerciseDetail[];
}

export interface WorkoutSummary {
  id: string;
  name: string;
  startedAt: number;
  completedAt: number | null;
  exerciseCount: number;
  completedSets: number;
  /** Sum of weight x reps over completed working sets, in kg. */
  tonnage: number;
  exerciseNames: string[];
}

export const BODY_METRIC_TYPES = ['bodyweight'] as const;
export type BodyMetricType = (typeof BODY_METRIC_TYPES)[number];

export interface BodyMetric {
  id: string;
  type: BodyMetricType;
  /** Bodyweight in kg. */
  value: number;
  recordedAt: number;
}

export interface CoachConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

/** One tool call made by the coach while producing an answer. Shown for transparency. */
export interface ToolTraceEntry {
  name: string;
  arguments: unknown;
  ok: boolean;
  summary: string;
  durationMs: number;
}

export type CoachRole = 'user' | 'assistant';

export interface CoachMessage {
  id: string;
  conversationId: string;
  role: CoachRole;
  content: string;
  model: string | null;
  trace: ToolTraceEntry[] | null;
  createdAt: number;
}

export const PROPOSAL_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'superseded',
  'failed',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** A change suggested by the coach that only takes effect after the user accepts it. */
export interface CoachProposal {
  id: string;
  conversationId: string;
  messageId: string | null;
  kind: string;
  /** Kind-specific data, validated by the agent layer. */
  payload: unknown;
  summary: string;
  reason: string;
  status: ProposalStatus;
  error: string | null;
  createdAt: number;
  resolvedAt: number | null;
}
