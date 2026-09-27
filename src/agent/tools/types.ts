import type { z } from 'zod';
import type { Database } from '@/db/database';
import type { AppSettings } from '@/types/settings';

/**
 * - `read`: no side effects.
 * - `auto`: low-risk write applied immediately and shown in the tool trace (Level A).
 * - `confirm`: creates a proposal; nothing changes until the user accepts it (Level B).
 */
export type PermissionLevel = 'read' | 'auto' | 'confirm';

export interface ToolContext {
  db: Database;
  settings: AppSettings;
  now: number;
  conversationId: string;
  /** Proposals created during the current turn, attached to the answer afterwards. */
  proposalIds: string[];
}

export interface ToolOutput {
  /** JSON-serializable result sent to the model. Keep it compact. */
  data: unknown;
  /** One-line description for the tool trace shown to the user. */
  summary: string;
}

export interface AgentTool<Schema extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  permission: PermissionLevel;
  schema: Schema;
  execute(args: z.output<Schema>, context: ToolContext): Promise<ToolOutput>;
}

/** An expected tool failure (unknown exercise, rejected proposal); the message goes to the model. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

/** Identity helper that keeps the schema type attached to `execute`. */
export function defineTool<Schema extends z.ZodType>(tool: AgentTool<Schema>): AgentTool<Schema> {
  return tool;
}
