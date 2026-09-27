import {
  PROPOSAL_STATUSES,
  type CoachConversation,
  type CoachMessage,
  type CoachProposal,
  type CoachRole,
  type ProposalStatus,
  type ToolTraceEntry,
} from '@/types/domain';
import { z } from 'zod';
import type { SqlExecutor, SqlRow } from '../driver';
import { ConflictError, NotFoundError } from '../errors';
import { newId } from '../ids';
import { placeholders, toNumber, toNumberOrNull, toStringOrNull, toStringValue } from './rows';

const traceSchema = z.array(
  z.object({
    name: z.string(),
    arguments: z.unknown(),
    ok: z.boolean(),
    summary: z.string(),
    durationMs: z.number(),
  }),
);

function mapConversation(row: SqlRow): CoachConversation {
  return {
    id: toStringValue(row.id),
    title: toStringValue(row.title),
    createdAt: toNumber(row.created_at),
    updatedAt: toNumber(row.updated_at),
  };
}

function mapMessage(row: SqlRow): CoachMessage {
  let trace: ToolTraceEntry[] | null = null;
  if (row.trace !== null && row.trace !== undefined) {
    // Traces are informational; an unreadable trace is dropped (with a warning) rather than
    // making the whole conversation unreadable.
    try {
      trace = traceSchema.parse(JSON.parse(toStringValue(row.trace))) as ToolTraceEntry[];
    } catch (error) {
      console.warn('Ignoring unreadable tool trace', row.id, error);
    }
  }
  return {
    id: toStringValue(row.id),
    conversationId: toStringValue(row.conversation_id),
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: toStringValue(row.content),
    model: toStringOrNull(row.model),
    trace,
    createdAt: toNumber(row.created_at),
  };
}

function mapProposal(row: SqlRow): CoachProposal {
  return {
    id: toStringValue(row.id),
    conversationId: toStringValue(row.conversation_id),
    messageId: toStringOrNull(row.message_id),
    kind: toStringValue(row.kind),
    payload: JSON.parse(toStringValue(row.payload)) as unknown,
    summary: toStringValue(row.summary),
    reason: toStringValue(row.reason),
    status: z.enum(PROPOSAL_STATUSES).parse(row.status),
    error: toStringOrNull(row.error),
    createdAt: toNumber(row.created_at),
    resolvedAt: toNumberOrNull(row.resolved_at),
  };
}

export async function createConversation(
  exec: SqlExecutor,
  title: string,
  now = Date.now(),
): Promise<string> {
  const id = newId();
  await exec.run(
    'INSERT INTO coach_conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [id, title.trim().slice(0, 120) || 'New conversation', now, now],
  );
  return id;
}

export async function listConversations(exec: SqlExecutor): Promise<CoachConversation[]> {
  const rows = await exec.query(
    'SELECT id, title, created_at, updated_at FROM coach_conversations ORDER BY updated_at DESC',
  );
  return rows.map(mapConversation);
}

export async function getConversation(exec: SqlExecutor, id: string): Promise<CoachConversation> {
  const rows = await exec.query(
    'SELECT id, title, created_at, updated_at FROM coach_conversations WHERE id = ?',
    [id],
  );
  if (!rows[0]) throw new NotFoundError('Conversation', id);
  return mapConversation(rows[0]);
}

export async function renameConversation(
  exec: SqlExecutor,
  id: string,
  title: string,
): Promise<void> {
  await exec.run('UPDATE coach_conversations SET title = ? WHERE id = ?', [
    title.trim().slice(0, 120),
    id,
  ]);
}

export async function deleteConversation(exec: SqlExecutor, id: string): Promise<void> {
  await exec.run('DELETE FROM coach_conversations WHERE id = ?', [id]);
}

export async function deleteAllConversations(exec: SqlExecutor): Promise<void> {
  await exec.run('DELETE FROM coach_conversations');
}

export async function addMessage(
  exec: SqlExecutor,
  input: {
    conversationId: string;
    role: CoachRole;
    content: string;
    model?: string | null;
    trace?: ToolTraceEntry[] | null;
  },
  now = Date.now(),
): Promise<string> {
  const id = newId();
  await exec.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO coach_messages (id, conversation_id, role, content, model, trace, created_at) VALUES ${placeholders(7)}`,
      [
        id,
        input.conversationId,
        input.role,
        input.content,
        input.model ?? null,
        input.trace ? JSON.stringify(input.trace) : null,
        now,
      ],
    );
    await tx.run('UPDATE coach_conversations SET updated_at = ? WHERE id = ?', [
      now,
      input.conversationId,
    ]);
  });
  return id;
}

export async function listMessages(
  exec: SqlExecutor,
  conversationId: string,
): Promise<CoachMessage[]> {
  const rows = await exec.query(
    `SELECT id, conversation_id, role, content, model, trace, created_at FROM coach_messages
     WHERE conversation_id = ? ORDER BY created_at, rowid`,
    [conversationId],
  );
  return rows.map(mapMessage);
}

export async function createProposal(
  exec: SqlExecutor,
  input: {
    conversationId: string;
    kind: string;
    payload: unknown;
    summary: string;
    reason: string;
  },
  now = Date.now(),
): Promise<string> {
  const id = newId();
  await exec.run(
    `INSERT INTO coach_proposals (id, conversation_id, message_id, kind, payload, summary, reason, status, error, created_at, resolved_at)
     VALUES ${placeholders(11)}`,
    [
      id,
      input.conversationId,
      null,
      input.kind,
      JSON.stringify(input.payload),
      input.summary,
      input.reason,
      'pending',
      null,
      now,
      null,
    ],
  );
  return id;
}

export async function attachProposalsToMessage(
  exec: SqlExecutor,
  proposalIds: readonly string[],
  messageId: string,
): Promise<void> {
  if (proposalIds.length === 0) return;
  await exec.run(
    `UPDATE coach_proposals SET message_id = ? WHERE id IN (${proposalIds.map(() => '?').join(', ')})`,
    [messageId, ...proposalIds],
  );
}

export async function getProposal(exec: SqlExecutor, id: string): Promise<CoachProposal> {
  const rows = await exec.query('SELECT * FROM coach_proposals WHERE id = ?', [id]);
  if (!rows[0]) throw new NotFoundError('Proposal', id);
  return mapProposal(rows[0]);
}

export async function listProposals(
  exec: SqlExecutor,
  conversationId: string,
): Promise<CoachProposal[]> {
  const rows = await exec.query(
    'SELECT * FROM coach_proposals WHERE conversation_id = ? ORDER BY created_at',
    [conversationId],
  );
  return rows.map(mapProposal);
}

/** Moves a pending proposal to a final status; throws ConflictError if it was already resolved. */
export async function resolveProposal(
  exec: SqlExecutor,
  id: string,
  status: Exclude<ProposalStatus, 'pending'>,
  { error = null, now = Date.now() }: { error?: string | null; now?: number } = {},
): Promise<void> {
  const result = await exec.run(
    "UPDATE coach_proposals SET status = ?, error = ?, resolved_at = ? WHERE id = ? AND status = 'pending'",
    [status, error, now, id],
  );
  if (result.changes === 0) {
    await getProposal(exec, id);
    throw new ConflictError('This proposal has already been resolved.');
  }
}
