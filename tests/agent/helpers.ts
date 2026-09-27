import type {
  AIProvider,
  CompletionRequest,
  CompletionResponse,
  ToolCall,
} from '@/agent/providers/provider';
import type { ToolContext } from '@/agent/tools/types';
import type { Database } from '@/db/database';
import { getSettings } from '@/db/repositories/settings';
import { createConversation } from '@/db/repositories/coach';
import { loadDemoData } from '@/services/demoData';
import { createTestDatabase, T0 } from '../fixtures';

export type ScriptStep =
  | Partial<CompletionResponse>
  | Error
  | ((request: CompletionRequest) => Partial<CompletionResponse>);

/** A fake model that replays scripted responses and records every request it receives. */
export class ScriptedProvider implements AIProvider {
  readonly id = 'scripted';
  readonly requests: CompletionRequest[] = [];

  constructor(private readonly script: ScriptStep[]) {}

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    this.requests.push({
      ...request,
      messages: request.messages.map((message) => ({ ...message })),
    });
    const step = this.script.shift();
    if (step === undefined) throw new Error('The scripted provider ran out of responses');
    if (step instanceof Error) throw step;
    const partial = typeof step === 'function' ? step(request) : step;
    const response: CompletionResponse = {
      text: '',
      toolCalls: [],
      finishReason: 'stop',
      model: 'test/model',
      ...partial,
    };
    if (response.text) request.onTextDelta?.(response.text);
    return response;
  }
}

let callCounter = 0;
export function call(name: string, args: unknown): ToolCall {
  callCounter += 1;
  return {
    id: `call_${callCounter}`,
    name,
    arguments: typeof args === 'string' ? args : JSON.stringify(args),
  };
}

/** Database with eight weeks of sample training and a conversation. */
export async function coachFixture(): Promise<{
  db: Database;
  conversationId: string;
  context: ToolContext;
}> {
  const db = await createTestDatabase();
  await loadDemoData(db, T0);
  const conversationId = await createConversation(db, 'Test', T0);
  const settings = await getSettings(db);
  return {
    db,
    conversationId,
    context: { db, settings, now: T0, conversationId, proposalIds: [] },
  };
}
