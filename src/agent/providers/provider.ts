export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON arguments as produced by the model; validated before execution. */
  arguments: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string | null;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  /** Provider reasoning state that must be echoed back unchanged within a tool loop. */
  reasoningDetails?: unknown;
}

export interface ToolSchema {
  name: string;
  description: string;
  /** JSON Schema of the arguments object. */
  parameters: Record<string, unknown>;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  tools?: ToolSchema[];
  toolChoice?: 'auto' | 'none';
  signal?: AbortSignal;
  /** Receives visible text as it streams. */
  onTextDelta?: (delta: string) => void;
  maxTokens?: number;
  temperature?: number;
}

export interface CompletionResponse {
  text: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  /** The model that actually served the request (routers pick one). */
  model: string;
  reasoningDetails?: unknown;
  usage?: { promptTokens: number; completionTokens: number };
}

/** A chat-completion backend. Implementations must not depend on the agent or the database. */
export interface AIProvider {
  readonly id: string;
  complete(request: CompletionRequest): Promise<CompletionResponse>;
}

export type ProviderErrorKind =
  | 'auth'
  | 'insufficient_credits'
  | 'rate_limit'
  | 'model_unavailable'
  | 'unsupported'
  | 'bad_request'
  | 'moderation'
  | 'timeout'
  | 'network'
  | 'server'
  | 'aborted'
  | 'invalid_response';

/** A provider failure with a user-presentable message and a machine-readable kind. */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly details: {
      status?: number;
      retryAfterSeconds?: number;
      providerMessage?: string;
    } = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProviderError';
  }
}
