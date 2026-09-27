/**
 * Minimal Server-Sent Events reader: yields the `data` payload of each event. Comment lines
 * (keep-alives such as ": OPENROUTER PROCESSING"), `event:`/`id:` fields and blank payloads are
 * skipped; multi-line data fields are joined with newlines as the SSE specification requires.
 */
export async function* readSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  let finished = false;

  function* processLines(final: boolean): Generator<string> {
    while (true) {
      const index = buffer.search(/\r\n|\r|\n/);
      if (index === -1) break;
      // A trailing '\r' may be the first half of a '\r\n' split across chunks.
      if (!final && buffer[index] === '\r' && index === buffer.length - 1) break;
      const separatorLength = buffer.startsWith('\r\n', index) ? 2 : 1;
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + separatorLength);
      if (line === '') {
        if (dataLines.length > 0) {
          yield dataLines.join('\n');
          dataLines = [];
        }
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }
  }

  try {
    while (!finished) {
      const { value, done } = await reader.read();
      finished = done;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      yield* processLines(done);
    }
    if (buffer.startsWith('data:')) dataLines.push(buffer.slice(5).replace(/^ /, ''));
    if (dataLines.length > 0) yield dataLines.join('\n');
  } finally {
    reader.releaseLock();
  }
}
