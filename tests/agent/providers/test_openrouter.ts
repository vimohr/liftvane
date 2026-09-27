import { describe, expect, it, vi } from 'vitest';
import {
  fetchKeyInfo,
  fetchModels,
  mergeReasoningDetails,
  OpenRouterProvider,
} from '@/agent/providers/openrouter';
import { ProviderError } from '@/agent/providers/provider';

function sseResponse(events: unknown[], { raw = [] as string[] } = {}): Response {
  const body = [
    ...raw,
    ...events.map(
      (event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`,
    ),
  ].join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const chunk = (delta: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  model: 'qwen/qwen3.8-27b:free',
  choices: [{ index: 0, delta, finish_reason: null }],
  ...extra,
});

describe('OpenRouterProvider', () => {
  it('streams text and sends tools, messages and the key', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      sseResponse(
        [
          chunk({ content: 'Hello' }),
          chunk({ content: ' there' }),
          {
            choices: [{ delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 2 },
          },
          '[DONE]',
        ],
        {
          raw: [': OPENROUTER PROCESSING\n\n'],
        },
      ),
    );
    const provider = new OpenRouterProvider({
      apiKey: 'sk-test',
      model: 'openrouter/free',
      fetch: fetchMock as typeof fetch,
    });
    const deltas: string[] = [];
    const response = await provider.complete({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      tools: [{ name: 'get_x', description: 'x', parameters: { type: 'object', properties: {} } }],
      toolChoice: 'auto',
      onTextDelta: (delta) => deltas.push(delta),
    });
    expect(response).toMatchObject({
      text: 'Hello there',
      toolCalls: [],
      finishReason: 'stop',
      model: 'qwen/qwen3.8-27b:free',
    });
    expect(response.usage).toEqual({ promptTokens: 10, completionTokens: 2 });
    expect(deltas).toEqual(['Hello', ' there']);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://openrouter.ai/api/v1/chat/completions');
    const headers = init!.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    expect(headers['HTTP-Referer']).toBeUndefined();
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ model: 'openrouter/free', stream: true, tool_choice: 'auto' });
    expect(body.tools[0]).toEqual({
      type: 'function',
      function: { name: 'get_x', description: 'x', parameters: { type: 'object', properties: {} } },
    });
  });

  it('assembles streamed tool calls and echoes tool messages in OpenAI format', async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        chunk({
          tool_calls: [
            {
              index: 0,
              id: 'call_1',
              type: 'function',
              function: { name: 'get_exercise_report', arguments: '' },
            },
          ],
        }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '{"exer' } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: 'cise":"bench"}' } }] }),
        chunk({
          tool_calls: [
            { index: 1, id: 'call_2', function: { name: 'get_current_program', arguments: '{}' } },
          ],
        }),
        chunk({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'Check ' }] }),
        chunk({
          reasoning_details: [
            { type: 'reasoning.text', index: 0, text: 'bench.', signature: 'sig' },
          ],
        }),
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        '[DONE]',
      ]),
    );
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: fetchMock as typeof fetch,
    });
    const response = await provider.complete({
      messages: [
        { role: 'user', content: 'q' },
        {
          role: 'assistant',
          content: null,
          toolCalls: [{ id: 'c0', name: 't', arguments: '{}' }],
          reasoningDetails: [{ type: 'x' }],
        },
        { role: 'tool', toolCallId: 'c0', content: '{"ok":true}' },
      ],
    });
    expect(response.toolCalls).toEqual([
      { id: 'call_1', name: 'get_exercise_report', arguments: '{"exercise":"bench"}' },
      { id: 'call_2', name: 'get_current_program', arguments: '{}' },
    ]);
    expect(response.finishReason).toBe('tool_calls');
    expect(response.reasoningDetails).toEqual([
      { type: 'reasoning.text', index: 0, text: 'Check bench.', signature: 'sig' },
    ]);
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ).messages;
    expect(sent[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c0', type: 'function', function: { name: 't', arguments: '{}' } }],
      reasoning_details: [{ type: 'x' }],
    });
    expect(sent[2]).toEqual({ role: 'tool', tool_call_id: 'c0', content: '{"ok":true}' });
  });

  it('parses non-streaming JSON responses', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        model: 'a/b',
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              content: null,
              tool_calls: [{ id: 'x', function: { name: 'get_x', arguments: '{}' } }],
            },
          },
        ],
      }),
    );
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: fetchMock as typeof fetch,
    });
    const response = await provider.complete({ messages: [{ role: 'user', content: 'q' }] });
    expect(response).toMatchObject({
      text: '',
      model: 'a/b',
      toolCalls: [{ id: 'x', name: 'get_x', arguments: '{}' }],
    });
  });

  it.each([
    [401, 'User not found.', 'auth'],
    [402, 'Insufficient credits', 'insufficient_credits'],
    [404, 'No endpoints found that support tool use.', 'unsupported'],
    [404, 'No endpoints found for bogus/model.', 'model_unavailable'],
    [429, 'Rate limit exceeded: free-models-per-day', 'rate_limit'],
    [503, 'No available providers', 'model_unavailable'],
    [500, 'Internal error', 'server'],
    [400, 'Invalid request', 'bad_request'],
  ])('maps HTTP %i (%s) to %s', async (status, message, kind) => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(status, { error: { code: status, message } }, { 'retry-after': '30' }),
    );
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: fetchMock as typeof fetch,
    });
    const error = await provider
      .complete({ messages: [{ role: 'user', content: 'q' }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).kind).toBe(kind);
    expect((error as ProviderError).details).toMatchObject({ status, providerMessage: message });
    if (status === 429) expect((error as ProviderError).details.retryAfterSeconds).toBe(30);
  });

  it('surfaces mid-stream errors', async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        chunk({ content: 'partial' }),
        {
          error: { code: 502, message: 'Provider disconnected' },
          choices: [{ delta: { content: '' }, finish_reason: 'error' }],
        },
      ]),
    );
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: fetchMock as typeof fetch,
    });
    await expect(
      provider.complete({ messages: [{ role: 'user', content: 'q' }] }),
    ).rejects.toMatchObject({ kind: 'model_unavailable' });
  });

  it('rejects malformed stream data', async () => {
    const fetchMock = vi.fn(async () => sseResponse(['{not json']));
    const provider = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: fetchMock as typeof fetch,
    });
    await expect(
      provider.complete({ messages: [{ role: 'user', content: 'q' }] }),
    ).rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it('reports network failures, cancellation and idle timeouts', async () => {
    const offline = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch,
    });
    await expect(offline.complete({ messages: [] })).rejects.toMatchObject({ kind: 'network' });

    const hanging = (async (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      })) as typeof fetch;
    const controller = new AbortController();
    const cancelled = new OpenRouterProvider({ apiKey: 'k', model: 'm', fetch: hanging }).complete({
      messages: [],
      signal: controller.signal,
    });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ kind: 'aborted' });

    const slow = new OpenRouterProvider({
      apiKey: 'k',
      model: 'm',
      fetch: hanging,
      idleTimeoutMs: 20,
    });
    await expect(slow.complete({ messages: [] })).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('mergeReasoningDetails', () => {
  it('concatenates fragments of the same block and keeps separate blocks apart', () => {
    expect(
      mergeReasoningDetails([
        { type: 'reasoning.summary', index: 0, summary: 'A' },
        { type: 'reasoning.text', index: 0, text: 'x' },
        { type: 'reasoning.summary', index: 0, summary: 'B' },
        { type: 'reasoning.encrypted', index: 1, data: 'abc' },
      ]),
    ).toEqual([
      { type: 'reasoning.summary', index: 0, summary: 'AB' },
      { type: 'reasoning.text', index: 0, text: 'x' },
      { type: 'reasoning.encrypted', index: 1, data: 'abc' },
    ]);
  });
});

describe('account and catalog helpers', () => {
  it('reads key limits', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        data: {
          label: 'phone',
          is_free_tier: true,
          limit_remaining: null,
          free_model_daily_requests: { used: 3, limit: 50, remaining: 47 },
        },
      }),
    );
    expect(await fetchKeyInfo('k', fetchMock as typeof fetch)).toEqual({
      label: 'phone',
      isFreeTier: true,
      creditLimitRemaining: null,
      freeRequestsUsedToday: 3,
      freeRequestsLimit: 50,
    });
  });

  it('flags free and tool-capable models', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        data: [
          {
            id: 'a/b:free',
            name: 'A',
            pricing: { prompt: '0', completion: '0' },
            supported_parameters: ['tools'],
          },
          {
            id: 'c/d',
            name: 'C',
            pricing: { prompt: '0.000001', completion: '0.000002' },
            supported_parameters: ['temperature'],
          },
        ],
      }),
    );
    expect(await fetchModels(fetchMock as typeof fetch)).toEqual([
      { id: 'a/b:free', name: 'A', contextLength: null, supportsTools: true, isFree: true },
      { id: 'c/d', name: 'C', contextLength: null, supportsTools: false, isFree: false },
    ]);
  });
});
