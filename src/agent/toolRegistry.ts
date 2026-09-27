import { z } from 'zod';
import type { ToolSchema } from './providers/provider';
import {
  getExerciseHistoryTool,
  getExerciseReportTool,
  getPersonalRecordsTool,
  getProgressionSuggestionTool,
  getWeeklyVolumeTool,
  searchExercisesTool,
} from './tools/exerciseTools';
import {
  addCoachNoteTool,
  proposeExerciseSwapTool,
  proposeProgramChangeTool,
} from './tools/mutationTools';
import {
  getAthleteProfileTool,
  getCurrentProgramTool,
  getCurrentWorkoutTool,
  getRecentWorkoutsTool,
  getTrainingSummaryTool,
} from './tools/trainingTools';
import type { AgentTool } from './tools/types';

export const AGENT_TOOLS: readonly AgentTool[] = [
  getExerciseReportTool,
  getCurrentWorkoutTool,
  getCurrentProgramTool,
  getTrainingSummaryTool,
  getRecentWorkoutsTool,
  getExerciseHistoryTool,
  getPersonalRecordsTool,
  getWeeklyVolumeTool,
  getProgressionSuggestionTool,
  searchExercisesTool,
  getAthleteProfileTool,
  proposeProgramChangeTool,
  proposeExerciseSwapTool,
  addCoachNoteTool,
] as AgentTool[];

/** JSON-schema keywords some providers reject; they carry no information the model needs. */
const STRIPPED_KEYS = new Set(['$schema', 'additionalProperties']);

function sanitize(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(sanitize);
  if (schema === null || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !STRIPPED_KEYS.has(key))
      .map(([key, value]) => [key, sanitize(value)]),
  );
}

export function toolSchemas(tools: readonly AgentTool[] = AGENT_TOOLS): ToolSchema[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: sanitize(z.toJSONSchema(tool.schema, { io: 'input' })) as Record<string, unknown>,
  }));
}

export function findTool(
  name: string,
  tools: readonly AgentTool[] = AGENT_TOOLS,
): AgentTool | undefined {
  return tools.find((tool) => tool.name === name);
}
