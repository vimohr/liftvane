import { z } from 'zod';
import {
  ProviderError,
  type AIProvider,
  type ChatMessage,
  type CompletionRequest,
  type CompletionResponse,
  type ProviderErrorKind,
  type ToolCall,
} from './provider';
import { readSseData } from './sse';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;

export interface OpenRouterConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Abort when no data arrives for this long; SSE keep-alives reset the timer. */
  idleTimeoutMs?: number;
}

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type OpenAiMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: OpenAiToolCall[];
      reasoning_details?: unknown;
    }
  | { role: 'tool'; tool_call_id: string; content: string };

function toOpenAiMessage(message: ChatMessage): OpenAiMessage {
  switch (message.role) {
    case 'system':
    case 'user':
      return { role: message.role, content: message.content ?? '' };
    case 'assistant': {
      const result: OpenAiMessage = { role: 'assistant', content: message.content || null };
      if (message.toolCalls?.length) {
        result.tool_calls = message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        }));
      }
      if (message.reasoningDetails !== undefined)
        result.reasoning_details = message.reasoningDetails;
      return result;
    }
    case 'tool':
      return {
        role: 'tool',
        tool_call_id: message.toolCallId ?? '',
        content: message.content ?? '',
      };
  }
}

/** No app-attribution headers are sent, so requests do not identify the app or user beyond the key. */
function headers(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
}

const errorBodySchema = z.object({
  error: z.object({
    code: z.union([z.number(), z.string()]).optional(),
    message: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }),
});

/** Maps an OpenRouter error (HTTP status or in-stream error) to a user-presentable ProviderError. */
export function mapOpenRouterError(
  status: number | undefined,
  providerMessage: string,
  retryAfterSeconds?: number,
): ProviderError {
  const lower = providerMessage.toLowerCase();
  const details = { status, retryAfterSeconds, providerMessage };
  let kind: ProviderErrorKind;
  let message: string;
  if (lower.includes('tool') && (lower.includes('support') || lower.includes('no endpoints'))) {
    kind = 'unsupported';
    message =
      'This model does not support tool calling, which the coach needs to read your training data. Choose another model.';
  } else if (status === 401) {
    kind = 'auth';
    message = 'OpenRouter rejected the API key. Check or replace it in Settings.';
  } else if (status === 402) {
    kind = 'insufficient_credits';
    message =
      'Your OpenRouter account does not have enough credits for this model. Use a free model or add credits.';
  } else if (status === 403) {
    kind = 'moderation';
    message = 'The request was blocked by the model provider (moderation or permissions).';
  } else if (status === 404 || lower.includes('no endpoints found')) {
    kind = 'model_unavailable';
    message =
      'The selected model is not available right now. Try again later or choose another model.';
  } else if (status === 408) {
    kind = 'timeout';
    message = 'The model took too long to respond. Try again.';
  } else if (status === 429) {
    kind = 'rate_limit';
    message =
      'Rate limit reached. Free models allow about 20 requests per minute and a daily quota (50 per day without purchased credits). Try again later.';
  } else if (status === 502 || status === 503) {
    kind = 'model_unavailable';
    message =
      'The model is temporarily unavailable. Try again in a moment or choose another model.';
  } else if (status !== undefined && status >= 500) {
    kind = 'server';
    message = 'OpenRouter reported a server error. Try again in a moment.';
  } else if (status === 400) {
    kind = 'bad_request';
    message = `The request was rejected: ${providerMessage || 'invalid request'}.`;
  } else {
    kind = 'server';
    message = `The model reported an error: ${providerMessage || 'unknown error'}.`;
  }
  return new ProviderError(kind, message, details);
}

async function errorFromResponse(response: Response): Promise<ProviderError> {
  const retryAfter = Number(response.headers.get('retry-after'));
  let providerMessage = response.statusText;
  const text = await response.text();
  try {
    const parsed = errorBodySchema.safeParse(JSON.parse(text));
    if (parsed.success && parsed.data.error.message) providerMessage = parsed.data.error.message;
  } catch {
    // Non-JSON error bodies (e.g. an HTML gateway page) keep the status text as the message.
    if (text.trim()) providerMessage = text.slice(0, 200);
  }
  return mapOpenRouterError(
    response.status,
    providerMessage,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
  );
}

interface ReasoningDetail {
  type?: string;
  index?: number;
  text?: string;
  summary?: string;
  [key: string]: unknown;
}

/**
 * Streamed reasoning details arrive as fragments. Fragments with the same type and index are one
 * block: text and summary are concatenated, other fields (signatures, encrypted data) take the
 * latest value. The merged blocks are echoed back after tool calls.
 */
export function mergeReasoningDetails(fragments: readonly ReasoningDetail[]): ReasoningDetail[] {
  const merged = new Map<string, ReasoningDetail>();
  for (const fragment of fragments) {
    const key = `${fragment.type ?? ''}:${fragment.index ?? 0}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...fragment });
      continue;
    }
    for (const [field, value] of Object.entries(fragment)) {
      if ((field === 'text' || field === 'summary') && typeof value === 'string') {
        current[field] = `${typeof current[field] === 'string' ? current[field] : ''}${value}`;
      } else if (value !== undefined && value !== null) {
        current[field] = value;
      }
    }
  }
  return [...merged.values()];
}

const streamChunkSchema = z.object({
  model: z.string().optional(),
  error: z
    .object({ code: z.union([z.number(), z.string()]).optional(), message: z.string().optional() })
    .optional(),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .partial()
    .nullable()
    .optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        delta: z
          .object({
            content: z.string().nullable().optional(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number().optional(),
                  id: z.string().nullable().optional(),
                  function: z
                    .object({
                      name: z.string().nullable().optional(),
                      arguments: z.string().nullable().optional(),
                    })
                    .optional(),
                }),
              )
              .nullable()
              .optional(),
            reasoning_details: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
          })
          .optional(),
        message: z
          .object({
            content: z.string().nullable().optional(),
            tool_calls: z
              .array(
                z.object({
                  id: z.string().optional(),
                  function: z.object({
                    name: z.string(),
                    arguments: z.string().nullable().optional(),
                  }),
                }),
              )
              .nullable()
              .optional(),
            reasoning_details: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

let fallbackCallCounter = 0;
const fallbackCallId = () =>
  `call_${Date.now().toString(36)}_${(fallbackCallCounter++).toString(36)}`;

export class OpenRouterProvider implements AIProvider {
  readonly id = 'openrouter';
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: OpenRouterConfig) {
    this.baseUrl = config.baseUrl ?? OPENROUTER_BASE_URL;
    this.fetchImpl = config.fetch ?? ((input, init) => fetch(input, init));
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    request.signal?.addEventListener('abort', abortFromCaller, { once: true });
    if (request.signal?.aborted) controller.abort();
    let timedOut = false;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.config.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
    };

    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: request.messages.map(toOpenAiMessage),
      stream: true,
    };
    if (request.tools?.length) {
      body.tools = request.tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }));
      body.tool_choice = request.toolChoice ?? 'auto';
    }
    if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
    if (request.temperature !== undefined) body.temperature = request.temperature;

    resetIdle();
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: headers(this.config.apiKey),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) throw await errorFromResponse(response);
      const contentType = response.headers.get('content-type') ?? '';
      if (response.body && contentType.includes('text/event-stream')) {
        return await this.readStream(response.body, request, resetIdle);
      }
      return this.readJson(await response.json());
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (request.signal?.aborted)
        throw new ProviderError('aborted', 'The request was cancelled.', {}, { cause: error });
      if (timedOut)
        throw new ProviderError(
          'timeout',
          'The model stopped responding. Try again.',
          {},
          { cause: error },
        );
      throw new ProviderError(
        'network',
        'Could not reach OpenRouter. Check your internet connection.',
        {},
        { cause: error },
      );
    } finally {
      clearTimeout(idleTimer);
      request.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  private async readStream(
    body: ReadableStream<Uint8Array>,
    request: CompletionRequest,
    onActivity: () => void,
  ): Promise<CompletionResponse> {
    let text = '';
    let model = this.config.model;
    let finishReason: string | null = null;
    let usage: CompletionResponse['usage'];
    const calls = new Map<number, ToolCall>();
    const reasoning: ReasoningDetail[] = [];

    for await (const data of readSseData(body)) {
      onActivity();
      if (data === '[DONE]') break;
      let raw: unknown;
      try {
        raw = JSON.parse(data);
      } catch (error) {
        throw new ProviderError(
          'invalid_response',
          'Received malformed data from the model.',
          {},
          { cause: error },
        );
      }
      const parsed = streamChunkSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ProviderError(
          'invalid_response',
          'Received an unexpected response from the model.',
          {},
          { cause: parsed.error },
        );
      }
      const chunk = parsed.data;
      if (chunk.error) {
        const status = typeof chunk.error.code === 'number' ? chunk.error.code : undefined;
        throw mapOpenRouterError(status, chunk.error.message ?? 'stream error');
      }
      if (chunk.model) model = chunk.model;
      if (chunk.usage?.prompt_tokens !== undefined && chunk.usage.completion_tokens !== undefined) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens,
          completionTokens: chunk.usage.completion_tokens,
        };
      }
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta;
      if (delta?.content) {
        text += delta.content;
        request.onTextDelta?.(delta.content);
      }
      for (const part of delta?.tool_calls ?? []) {
        const index = part.index ?? 0;
        const call = calls.get(index) ?? { id: '', name: '', arguments: '' };
        if (part.id) call.id = part.id;
        if (part.function?.name) call.name += part.function.name;
        if (part.function?.arguments) call.arguments += part.function.arguments;
        calls.set(index, call);
      }
      if (delta?.reasoning_details)
        reasoning.push(...(delta.reasoning_details as ReasoningDetail[]));
      if (choice.finish_reason) {
        finishReason = choice.finish_reason;
        if (choice.finish_reason === 'error') {
          throw new ProviderError('server', 'The model stopped with an error. Try again.');
        }
      }
    }

    const toolCalls = [...calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => ({ ...call, id: call.id || fallbackCallId() }))
      .filter((call) => call.name !== '');
    return {
      text,
      toolCalls,
      finishReason,
      model,
      reasoningDetails: reasoning.length ? mergeReasoningDetails(reasoning) : undefined,
      usage,
    };
  }

  private readJson(raw: unknown): CompletionResponse {
    const parsed = streamChunkSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError(
        'invalid_response',
        'Received an unexpected response from the model.',
        {},
        { cause: parsed.error },
      );
    }
    if (parsed.data.error) {
      const status =
        typeof parsed.data.error.code === 'number' ? parsed.data.error.code : undefined;
      throw mapOpenRouterError(status, parsed.data.error.message ?? 'error');
    }
    const choice = parsed.data.choices?.[0];
    const message = choice?.message;
    return {
      text: message?.content ?? '',
      toolCalls: (message?.tool_calls ?? []).map((call) => ({
        id: call.id || fallbackCallId(),
        name: call.function.name,
        arguments: call.function.arguments ?? '{}',
      })),
      finishReason: choice?.finish_reason ?? null,
      model: parsed.data.model ?? this.config.model,
      reasoningDetails: message?.reasoning_details ?? undefined,
    };
  }
}

const keyInfoSchema = z.object({
  data: z.object({
    label: z.string().nullable().optional(),
    limit: z.number().nullable().optional(),
    limit_remaining: z.number().nullable().optional(),
    usage: z.number().nullable().optional(),
    is_free_tier: z.boolean().nullable().optional(),
    free_model_daily_requests: z
      .object({
        used: z.number().nullable().optional(),
        limit: z.number().nullable().optional(),
        remaining: z.number().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
});

export interface KeyInfo {
  label: string | null;
  isFreeTier: boolean | null;
  creditLimitRemaining: number | null;
  freeRequestsUsedToday: number | null;
  freeRequestsLimit: number | null;
}

/** Verifies an API key and returns its limits (GET /key). */
export async function fetchKeyInfo(
  apiKey: string,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<KeyInfo> {
  let response: Response;
  try {
    response = await fetchImpl(`${OPENROUTER_BASE_URL}/key`, { headers: headers(apiKey) });
  } catch (error) {
    throw new ProviderError(
      'network',
      'Could not reach OpenRouter. Check your internet connection.',
      {},
      { cause: error },
    );
  }
  if (!response.ok) throw await errorFromResponse(response);
  const parsed = keyInfoSchema.safeParse(await response.json());
  if (!parsed.success)
    throw new ProviderError(
      'invalid_response',
      'OpenRouter returned unexpected key information.',
      {},
      { cause: parsed.error },
    );
  const data = parsed.data.data;
  return {
    label: data.label ?? null,
    isFreeTier: data.is_free_tier ?? null,
    creditLimitRemaining: data.limit_remaining ?? null,
    freeRequestsUsedToday: data.free_model_daily_requests?.used ?? null,
    freeRequestsLimit: data.free_model_daily_requests?.limit ?? null,
  };
}

const modelsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string().optional(),
      context_length: z.number().nullable().optional(),
      pricing: z
        .object({ prompt: z.string().optional(), completion: z.string().optional() })
        .partial()
        .optional(),
      supported_parameters: z.array(z.string()).nullable().optional(),
    }),
  ),
});

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number | null;
  supportsTools: boolean;
  isFree: boolean;
}

/** Public model catalog (no key needed). The free lineup changes often, so it is fetched live. */
export async function fetchModels(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<ModelInfo[]> {
  let response: Response;
  try {
    response = await fetchImpl(`${OPENROUTER_BASE_URL}/models`);
  } catch (error) {
    throw new ProviderError(
      'network',
      'Could not reach OpenRouter. Check your internet connection.',
      {},
      { cause: error },
    );
  }
  if (!response.ok) throw await errorFromResponse(response);
  const parsed = modelsSchema.safeParse(await response.json());
  if (!parsed.success)
    throw new ProviderError(
      'invalid_response',
      'OpenRouter returned an unexpected model list.',
      {},
      { cause: parsed.error },
    );
  return parsed.data.data.map((model) => ({
    id: model.id,
    name: model.name ?? model.id,
    contextLength: model.context_length ?? null,
    supportsTools: model.supported_parameters?.includes('tools') ?? false,
    isFree:
      model.id.endsWith(':free') ||
      (model.pricing?.prompt === '0' && model.pricing?.completion === '0'),
  }));
}
