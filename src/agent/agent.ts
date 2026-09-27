import type { z } from 'zod';
import type { Database } from '@/db/database';
import {
  addMessage,
  attachProposalsToMessage,
  getProposal,
  listMessages,
  resolveProposal,
} from '@/db/repositories/coach';
import { getActiveWorkoutId, getWorkout } from '@/db/repositories/workouts';
import type { ToolTraceEntry } from '@/types/domain';
import type { AppSettings } from '@/types/settings';
import { buildSystemPrompt } from './prompts';
import {
  ProviderError,
  type AIProvider,
  type ChatMessage,
  type ToolCall,
} from './providers/provider';
import { AGENT_TOOLS, findTool, toolSchemas } from './toolRegistry';
import { ToolError, type AgentTool, type ToolContext } from './tools/types';

export const MAX_AGENT_STEPS = 6;
const HISTORY_MESSAGES = 12;
const HISTORY_CHARACTERS = 12_000;
const TOOL_RESULT_CHARACTERS = 12_000;

export const CHAT_ONLY_NOTICE =
  '_Chat-only mode: this model cannot use tools, so this answer is not based on your training logs._';

export type CoachEvent =
  | { type: 'step'; index: number }
  | { type: 'text'; delta: string }
  | { type: 'tool_start'; callId: string; name: string }
  | { type: 'tool_end'; callId: string; name: string; ok: boolean; summary: string }
  | { type: 'chat_only' };

export interface CoachTurnOptions {
  db: Database;
  provider: AIProvider;
  settings: AppSettings;
  conversationId: string;
  /** New user text. Omit to retry: the conversation's last (unanswered) user message is answered again. */
  userText?: string;
  toolsEnabled?: boolean;
  signal?: AbortSignal;
  onEvent?: (event: CoachEvent) => void;
  now?: () => number;
  maxSteps?: number;
  tools?: readonly AgentTool[];
}

export interface CoachTurnResult {
  messageId: string;
  text: string;
  model: string;
  trace: ToolTraceEntry[];
  proposalIds: string[];
  chatOnly: boolean;
}

/** A failure of the agent itself (as opposed to the provider); the message is user-presentable. */
export class AgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentError';
  }
}

async function buildHistory(db: Database, conversationId: string): Promise<ChatMessage[]> {
  const messages = await listMessages(db, conversationId);
  const last = messages.at(-1);
  if (!last || last.role !== 'user') throw new AgentError('There is no question to answer.');
  const selected: ChatMessage[] = [];
  let characters = 0;
  for (const message of messages.slice(-HISTORY_MESSAGES).reverse()) {
    characters += message.content.length;
    if (selected.length > 0 && characters > HISTORY_CHARACTERS) break;
    selected.unshift({ role: message.role, content: message.content });
  }
  // Some providers require the conversation to start with a user message.
  while (selected[0]?.role === 'assistant') selected.shift();
  return selected;
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
    .join('; ');
}

function serializeResult(value: unknown): string {
  const text = JSON.stringify(value);
  if (text.length <= TOOL_RESULT_CHARACTERS) return text;
  return JSON.stringify({ truncated: true, partialResult: text.slice(0, TOOL_RESULT_CHARACTERS) });
}

async function executeToolCall(
  call: ToolCall,
  tools: readonly AgentTool[],
  context: ToolContext,
): Promise<{ content: string; trace: ToolTraceEntry }> {
  const started = Date.now();
  const finish = (ok: boolean, data: unknown, summary: string, args: unknown) => ({
    content: serializeResult(ok ? data : { error: data }),
    trace: { name: call.name, arguments: args, ok, summary, durationMs: Date.now() - started },
  });
  const tool = findTool(call.name, tools);
  if (!tool) return finish(false, `Unknown tool "${call.name}".`, 'Unknown tool', call.arguments);
  let raw: unknown;
  try {
    raw = call.arguments.trim() === '' ? {} : JSON.parse(call.arguments);
  } catch {
    // The model produced malformed JSON; tell it so it can retry with valid arguments.
    return finish(
      false,
      'The arguments were not valid JSON.',
      'Malformed arguments',
      call.arguments,
    );
  }
  const parsed = tool.schema.safeParse(raw);
  if (!parsed.success) {
    return finish(
      false,
      `Invalid arguments: ${formatIssues(parsed.error)}`,
      'Invalid arguments',
      raw,
    );
  }
  try {
    const output = await tool.execute(parsed.data, context);
    return finish(true, output.data, output.summary, parsed.data);
  } catch (error) {
    if (error instanceof ToolError) return finish(false, error.message, error.message, parsed.data);
    throw error;
  }
}

/**
 * Runs one coach turn: stores the user message, lets the model call local tools until it answers
 * (bounded by `maxSteps`), stores the answer with its tool trace, and returns it. Write tools only
 * create proposals; nothing in the program changes without the user's approval.
 */
export async function runCoachTurn(options: CoachTurnOptions): Promise<CoachTurnResult> {
  const {
    db,
    provider,
    settings,
    conversationId,
    signal,
    onEvent,
    now = Date.now,
    maxSteps = MAX_AGENT_STEPS,
    tools = AGENT_TOOLS,
  } = options;
  let toolsEnabled = options.toolsEnabled ?? true;

  if (options.userText !== undefined) {
    const text = options.userText.trim();
    if (text === '') throw new AgentError('Type a question first.');
    await addMessage(db, { conversationId, role: 'user', content: text }, now());
  }
  const history = await buildHistory(db, conversationId);
  const activeWorkoutId = await getActiveWorkoutId(db);
  const workoutInProgress = activeWorkoutId ? (await getWorkout(db, activeWorkoutId)).name : null;
  const context: ToolContext = { db, settings, now: now(), conversationId, proposalIds: [] };
  const trace: ToolTraceEntry[] = [];

  const systemMessage = (): ChatMessage => ({
    role: 'system',
    content: buildSystemPrompt({ settings, now: context.now, workoutInProgress, toolsEnabled }),
  });
  let messages: ChatMessage[] = [systemMessage(), ...history];
  const texts: string[] = [];
  let model = '';
  let answered = false;

  try {
    for (let step = 0; step < maxSteps && !answered; step += 1) {
      onEvent?.({ type: 'step', index: step });
      const lastStep = step === maxSteps - 1;
      let response;
      try {
        response = await provider.complete({
          messages,
          tools: toolsEnabled ? toolSchemas(tools) : undefined,
          toolChoice: toolsEnabled ? (lastStep ? 'none' : 'auto') : undefined,
          signal,
          onTextDelta: (delta) => onEvent?.({ type: 'text', delta }),
        });
      } catch (error) {
        if (
          error instanceof ProviderError &&
          error.kind === 'unsupported' &&
          toolsEnabled &&
          step === 0
        ) {
          toolsEnabled = false;
          onEvent?.({ type: 'chat_only' });
          messages = [systemMessage(), ...history];
          step -= 1;
          continue;
        }
        throw error;
      }
      model = response.model;
      if (response.text.trim()) texts.push(response.text.trim());
      if (response.toolCalls.length === 0 || !toolsEnabled) {
        answered = true;
        break;
      }
      if (lastStep) {
        throw new AgentError(
          'The coach needed too many steps to answer. Try a more specific question.',
        );
      }
      messages.push({
        role: 'assistant',
        content: response.text || null,
        toolCalls: response.toolCalls,
        reasoningDetails: response.reasoningDetails,
      });
      for (const call of response.toolCalls) {
        onEvent?.({ type: 'tool_start', callId: call.id, name: call.name });
        const result = await executeToolCall(call, tools, context);
        trace.push(result.trace);
        onEvent?.({
          type: 'tool_end',
          callId: call.id,
          name: call.name,
          ok: result.trace.ok,
          summary: result.trace.summary,
        });
        messages.push({ role: 'tool', toolCallId: call.id, content: result.content });
      }
    }

    const answer = texts.join('\n\n');
    if (!answered || answer === '') {
      throw new AgentError(
        'The model returned an empty answer. Try again or choose another model.',
      );
    }
    const content = toolsEnabled ? answer : `${CHAT_ONLY_NOTICE}\n\n${answer}`;
    const messageId = await addMessage(
      db,
      { conversationId, role: 'assistant', content, model, trace: trace.length ? trace : null },
      now(),
    );
    await attachProposalsToMessage(db, context.proposalIds, messageId);
    return {
      messageId,
      text: content,
      model,
      trace,
      proposalIds: context.proposalIds,
      chatOnly: !toolsEnabled,
    };
  } catch (error) {
    // Proposals from an unfinished answer have no explanation attached; withdraw them.
    try {
      await withdrawPendingProposals(db, context.proposalIds, now());
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'The coach turn failed and its proposals could not be withdrawn',
        {
          cause: cleanupError,
        },
      );
    }
    throw error;
  }
}

async function withdrawPendingProposals(
  db: Database,
  proposalIds: readonly string[],
  time: number,
): Promise<void> {
  for (const proposalId of proposalIds) {
    const proposal = await getProposal(db, proposalId);
    if (proposal.status === 'pending') {
      await resolveProposal(db, proposalId, 'failed', {
        error: 'The coach did not finish its answer.',
        now: time,
      });
    }
  }
}
