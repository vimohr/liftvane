import { OpenRouterProvider, fetchModels, type ModelInfo } from '@/agent/providers/openrouter';
import { ProviderError } from '@/agent/providers/provider';
import { AUTO_FREE_MODEL, resolveModelId, type AppSettings } from '@/types/settings';
import { getOpenRouterKey } from './secureStorage';

const CATALOG_TTL_MS = 60 * 60 * 1000;
let catalog: { models: ModelInfo[]; fetchedAt: number } | null = null;

/** OpenRouter's model list, cached for an hour. The free lineup changes, so it is never hard-coded. */
export async function getModelCatalog({ force = false }: { force?: boolean } = {}): Promise<
  ModelInfo[]
> {
  if (!force && catalog && Date.now() - catalog.fetchedAt < CATALOG_TTL_MS) return catalog.models;
  const models = await fetchModels();
  catalog = { models, fetchedAt: Date.now() };
  return models;
}

/**
 * Whether the configured model advertises tool calling. The free router selects tool-capable
 * models itself. If the catalog cannot be loaded the answer is optimistic: the agent falls back to
 * chat-only mode when the provider reports that tools are unsupported.
 */
export async function modelSupportsTools(modelId: string): Promise<boolean> {
  if (modelId === AUTO_FREE_MODEL) return true;
  try {
    const model = (await getModelCatalog()).find((candidate) => candidate.id === modelId);
    return model ? model.supportsTools : true;
  } catch (error) {
    console.warn('Model catalog unavailable; assuming tool support', error);
    return true;
  }
}

export async function createCoachProvider(
  settings: AppSettings,
): Promise<{ provider: OpenRouterProvider; modelId: string }> {
  const apiKey = await getOpenRouterKey();
  if (!apiKey)
    throw new ProviderError('auth', 'Add your OpenRouter API key in Settings to use the coach.');
  const modelId = resolveModelId(settings.ai);
  return { provider: new OpenRouterProvider({ apiKey, model: modelId }), modelId };
}

export const TOOL_LABELS: Record<string, string> = {
  get_exercise_report: 'Reviewed exercise report',
  get_current_workout: "Checked today's workout",
  get_current_program: 'Read your program',
  get_training_summary: 'Summarized recent training',
  get_recent_workouts: 'Read recent workouts',
  get_exercise_history: 'Read exercise history',
  get_personal_records: 'Checked records',
  get_weekly_volume: 'Counted weekly volume',
  get_progression_suggestion: 'Ran progression rules',
  search_exercises: 'Searched exercises',
  get_athlete_profile: 'Read your profile',
  propose_program_change: 'Prepared a proposal',
  propose_exercise_swap: 'Prepared a swap',
  add_coach_note: 'Added a coach note',
};

export const toolLabel = (name: string) => TOOL_LABELS[name] ?? name;
