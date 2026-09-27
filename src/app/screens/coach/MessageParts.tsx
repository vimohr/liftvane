import Markdown from 'react-markdown';
import { toolLabel } from '@/services/coach';
import type { ToolTraceEntry } from '@/types/domain';

/** Renders model output as Markdown. Raw HTML is not rendered, and links open outside the app. */
export function AssistantMarkdown({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      components={{
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ),
        img: () => null,
      }}
    >
      {text}
    </Markdown>
  );
}

/** "What the coach looked at": the tools used for an answer and the model that produced it. */
export function ToolTrace({
  trace,
  model,
}: {
  trace: ToolTraceEntry[] | null;
  model: string | null;
}) {
  if (!trace?.length && !model) return null;
  return (
    <details className="ch-trace">
      <summary>
        {trace?.length
          ? `Used ${trace.length} tool${trace.length === 1 ? '' : 's'}`
          : 'Answered without tools'}
        {model ? ` · ${model}` : ''}
      </summary>
      {trace?.length ? (
        <ul>
          {trace.map((entry, index) => (
            <li key={index}>
              {toolLabel(entry.name)}: {entry.summary}
              {!entry.ok && ' (failed)'}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
