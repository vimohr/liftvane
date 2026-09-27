import { describe, expect, it } from 'vitest';
import { readSseData } from '@/agent/providers/sse';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(chunks: string[]): Promise<string[]> {
  const events: string[] = [];
  for await (const data of readSseData(streamOf(chunks))) events.push(data);
  return events;
}

describe('readSseData', () => {
  it('yields data payloads and skips comments', async () => {
    expect(
      await collect([': OPENROUTER PROCESSING\n\n', 'data: {"a":1}\n\n', 'data: [DONE]\n\n']),
    ).toEqual(['{"a":1}', '[DONE]']);
  });

  it('reassembles events split across chunks, including CRLF boundaries', async () => {
    expect(await collect(['data: {"a"', ':1}\r', '\n\r\n', 'data: x\r\n\r\n'])).toEqual([
      '{"a":1}',
      'x',
    ]);
  });

  it('joins multi-line data fields and ignores other fields', async () => {
    expect(await collect(['event: message\nid: 7\ndata: line1\ndata: line2\n\n'])).toEqual([
      'line1\nline2',
    ]);
  });

  it('flushes a final event without a trailing blank line', async () => {
    expect(await collect(['data: last'])).toEqual(['last']);
  });
});
