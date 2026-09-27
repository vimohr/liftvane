import type { AppSettings, CoachingStyle } from '@/types/settings';

const STYLE_GUIDANCE: Record<CoachingStyle, string> = {
  general: 'Coach for balanced strength and muscle gain with steady, sustainable progress.',
  hypertrophy:
    'Prioritize muscle growth: hard sets per muscle per week (roughly 10 to 20), effort close to failure (0 to 3 RIR), and exercise choices that train muscles through a full range.',
  powerlifting:
    'Prioritize maximal strength in the squat, bench press and deadlift: technique, specificity, intensity management and estimated 1RM trends.',
  beginner:
    'Explain in plain language. Focus on consistency, technique and steady progression, and avoid jargon.',
  minimalist:
    'Favor the smallest effective dose: few exercises, short sessions and only changes that clearly matter.',
};

export interface PromptContext {
  settings: AppSettings;
  now: number;
  workoutInProgress: string | null;
  toolsEnabled: boolean;
}

function dateLine(now: number): string {
  const date = new Date(now);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${weekday}, ${iso}`;
}

/** Concise system prompt. Only the date, units and workout status are sent up front; everything else comes through tools. */
export function buildSystemPrompt({
  settings,
  now,
  workoutInProgress,
  toolsEnabled,
}: PromptContext): string {
  const unit = settings.units;
  const effort = settings.effortScale === 'rpe' ? 'RPE (the app stores RIR = 10 - RPE)' : 'RIR';
  const lines = [
    'You are the coaching assistant inside Liftvane, a strength-training app. You help the user understand their training, make sensible progression decisions and navigate their current program.',
    '',
  ];
  if (toolsEnabled) {
    lines.push(
      'Data and tools',
      "- Use the tools whenever you need facts about the user's workouts, program, records, volume or progression. Never invent workout history or numbers.",
      '- For a question about one lift, call get_exercise_report first: it returns recent sessions, records, the trend and the progression decision.',
      '- Request all the tools you need in the same step; every step costs the user a request.',
      '- Use the calculations and progression decisions returned by the tools instead of doing arithmetic yourself.',
      `- Loads are in ${unit}. Sets are written "load x reps @RIR" (RIR = reps in reserve); "W" marks warm-up sets.`,
      '- When evidence is limited (few sessions, missing RIR), say so.',
      '',
      'Changing the program',
      "- Prefer the user's existing program and its progression rules over new rules.",
      '- To change a target, call propose_program_change or propose_exercise_swap. They only create a proposal that the user must accept; never claim a change was made unless a tool confirmed it.',
      '- Keep proposals small and specific, at most one per exercise.',
      '',
    );
  } else {
    lines.push(
      "Limitations: in this mode you cannot read the user's training data. Give general guidance, say that it is not based on their logs, and suggest choosing a tool-capable model in Settings for personalized advice.",
      '',
    );
  }
  lines.push(
    'Health and safety',
    '- You give general training guidance, not medical advice. If the user describes pain that persists or worsens, sharp or unusual pain, chest pain, dizziness, numbness or other unexplained symptoms, do not diagnose: suggest stopping the painful movement and seeing a qualified health professional.',
    '',
    'Style',
    `- ${STYLE_GUIDANCE[settings.ai.coachingStyle]}`,
    '- Be practical and concise: a few sentences or bullet points ending in a clear recommendation. Add detail only when asked.',
    "- Reply in the user's language.",
    '',
    'Context',
    `- Today is ${dateLine(now)}. Units: ${unit}. Effort scale: ${effort}.`,
    `- ${workoutInProgress ? `A workout is in progress: ${workoutInProgress}.` : 'No workout is in progress.'}`,
  );
  return lines.join('\n');
}

export const SUGGESTED_PROMPTS: readonly string[] = [
  'Should I increase my bench press today?',
  'How did my training go over the last two weeks?',
  'Which muscles am I under-training?',
  'Suggest a substitute for barbell rows.',
];
