import type { ProgressionRule } from '@/training/types';

export interface TemplateExercise {
  exerciseId: string;
  sets: number;
  minReps: number;
  maxReps: number;
  rir: number | null;
  restSeconds?: number;
  rule?: ProgressionRule;
}

export interface ProgramTemplate {
  id: string;
  name: string;
  description: string;
  days: { name: string; exercises: TemplateExercise[] }[];
}

const slot = (
  exerciseId: string,
  sets: number,
  minReps: number,
  maxReps: number,
  rir: number | null = 2,
  extra: Partial<TemplateExercise> = {},
): TemplateExercise => ({ exerciseId, sets, minReps, maxReps, rir, ...extra });

const MAIN_LIFT_REST = 180;
const ACCESSORY_REST = 90;
const doubleProgression = (requiredSuccesses: number): ProgressionRule => ({
  type: 'double_progression',
  increment: null,
  requiredSuccesses,
  deload: { afterFailures: 3, percent: 0.1 },
});
const linear = (): ProgressionRule => ({
  type: 'linear',
  increment: null,
  deload: { afterFailures: 3, percent: 0.1 },
});

export const PROGRAM_TEMPLATES: readonly ProgramTemplate[] = [
  {
    id: 'upper-lower',
    name: 'Upper / Lower',
    description:
      'Four days per week alternating upper- and lower-body sessions. Double progression.',
    days: [
      {
        name: 'Upper A',
        exercises: [
          slot('bench-press', 3, 6, 8, 2, {
            restSeconds: MAIN_LIFT_REST,
            rule: doubleProgression(2),
          }),
          slot('barbell-row', 3, 6, 8, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('overhead-press', 3, 8, 10, 2),
          slot('lat-pulldown', 3, 8, 12, 2),
          slot('dumbbell-curl', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('triceps-pushdown', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Lower A',
        exercises: [
          slot('back-squat', 3, 5, 8, 2, {
            restSeconds: MAIN_LIFT_REST,
            rule: doubleProgression(2),
          }),
          slot('romanian-deadlift', 3, 8, 10, 2),
          slot('leg-press', 2, 10, 15, 2),
          slot('lying-leg-curl', 3, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('standing-calf-raise', 3, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Upper B',
        exercises: [
          slot('incline-dumbbell-press', 3, 8, 12, 2),
          slot('pull-up', 3, 6, 10, 2),
          slot('seated-cable-row', 3, 8, 12, 2),
          slot('lateral-raise', 3, 12, 20, 1, { restSeconds: ACCESSORY_REST }),
          slot('overhead-cable-triceps-extension', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('hammer-curl', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Lower B',
        exercises: [
          slot('deadlift', 3, 4, 6, 2, { restSeconds: MAIN_LIFT_REST, rule: doubleProgression(2) }),
          slot('bulgarian-split-squat', 3, 8, 12, 2),
          slot('hip-thrust', 3, 8, 12, 2),
          slot('leg-extension', 3, 12, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('seated-calf-raise', 3, 12, 20, 1, { restSeconds: ACCESSORY_REST }),
          slot('hanging-leg-raise', 3, 10, 15, 2, {
            restSeconds: ACCESSORY_REST,
            rule: { type: 'manual' },
          }),
        ],
      },
    ],
  },
  {
    id: 'full-body',
    name: 'Full Body',
    description: 'Three full-body sessions per week. Suits beginners and busy schedules.',
    days: [
      {
        name: 'Full Body A',
        exercises: [
          slot('back-squat', 3, 5, 8, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('bench-press', 3, 6, 8, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('barbell-row', 3, 8, 10, 2),
          slot('lateral-raise', 2, 12, 20, 1, { restSeconds: ACCESSORY_REST }),
          slot('cable-crunch', 2, 10, 15, 2, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Full Body B',
        exercises: [
          slot('deadlift', 2, 4, 6, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('overhead-press', 3, 6, 10, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('lat-pulldown', 3, 8, 12, 2),
          slot('lying-leg-curl', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('dumbbell-curl', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Full Body C',
        exercises: [
          slot('leg-press', 3, 10, 15, 2),
          slot('incline-dumbbell-press', 3, 8, 12, 2),
          slot('seated-cable-row', 3, 8, 12, 2),
          slot('romanian-deadlift', 2, 8, 10, 2),
          slot('triceps-pushdown', 2, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
    ],
  },
  {
    id: 'push-pull-legs',
    name: 'Push / Pull / Legs',
    description: 'Three rotating sessions; run them 3 or 6 days per week. Double progression.',
    days: [
      {
        name: 'Push',
        exercises: [
          slot('bench-press', 3, 6, 8, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('overhead-press', 3, 8, 10, 2),
          slot('incline-dumbbell-press', 2, 8, 12, 2),
          slot('lateral-raise', 3, 12, 20, 1, { restSeconds: ACCESSORY_REST }),
          slot('triceps-pushdown', 3, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Pull',
        exercises: [
          slot('pull-up', 3, 6, 10, 2),
          slot('barbell-row', 3, 6, 10, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('seated-cable-row', 2, 10, 12, 2),
          slot('face-pull', 3, 12, 20, 1, { restSeconds: ACCESSORY_REST }),
          slot('barbell-curl', 3, 8, 12, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
      {
        name: 'Legs',
        exercises: [
          slot('back-squat', 3, 5, 8, 2, { restSeconds: MAIN_LIFT_REST }),
          slot('romanian-deadlift', 3, 8, 10, 2),
          slot('leg-press', 2, 10, 15, 2),
          slot('lying-leg-curl', 3, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
          slot('standing-calf-raise', 3, 10, 15, 1, { restSeconds: ACCESSORY_REST }),
        ],
      },
    ],
  },
  {
    id: 'beginner-5x5',
    name: 'Beginner 5×5',
    description:
      'Two alternating sessions of basic barbell lifts with linear progression and automatic deloads.',
    days: [
      {
        name: 'Workout A',
        exercises: [
          slot('back-squat', 5, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
          slot('bench-press', 5, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
          slot('barbell-row', 5, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
        ],
      },
      {
        name: 'Workout B',
        exercises: [
          slot('back-squat', 5, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
          slot('overhead-press', 5, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
          slot('deadlift', 1, 5, 5, null, { restSeconds: MAIN_LIFT_REST, rule: linear() }),
        ],
      },
    ],
  },
];
