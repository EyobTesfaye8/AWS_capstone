import type { PoolClient } from 'pg';
import { query } from '../db/pool';
import type { ChatMessageRecord, Citation } from '../types/scan.types';

const CHAT_MESSAGE_COLUMNS = `
  id,
  scan_id,
  sender,
  message_text,
  citations_json,
  is_refusal,
  created_at
`;

interface ChatMessageRow {
  id: string;
  scan_id: string;
  sender: 'user' | 'assistant';
  message_text: string;
  citations_json: Citation[];
  is_refusal: boolean;
  created_at: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapChatMessageRow(row: ChatMessageRow): ChatMessageRecord {
  return {
    id: row.id,
    scan_id: row.scan_id,
    sender: row.sender,
    message_text: row.message_text,
    citations_json: row.citations_json,
    is_refusal: row.is_refusal,
    created_at: toIsoString(row.created_at),
  };
}

export interface InsertMessagePairInput {
  scanId: string;
  userText: string;
  assistantText: string;
  assistantCitations: Citation[];
  isRefusal: boolean;
}

export async function listMessagesByScan(
  scanId: string,
  limit: number,
  offset: number,
): Promise<{ rows: ChatMessageRecord[]; total: number }> {
  const countResult = await query<{ total: string }>(
    `SELECT COUNT(*)::text AS total
     FROM chat_messages
     WHERE scan_id = $1`,
    [scanId],
  );
  const total = Number(countResult.rows[0]?.total ?? 0);

  const rowsResult = await query<ChatMessageRow>(
    `SELECT ${CHAT_MESSAGE_COLUMNS}
     FROM chat_messages
     WHERE scan_id = $1
     ORDER BY created_at ASC, CASE WHEN sender = 'user' THEN 0 ELSE 1 END ASC, id ASC
     LIMIT $2 OFFSET $3`,
    [scanId, limit, offset],
  );

  return {
    rows: rowsResult.rows.map(mapChatMessageRow),
    total,
  };
}

export async function getRecentMessages(
  scanId: string,
  limit: number,
): Promise<ChatMessageRecord[]> {
  const rowsResult = await query<ChatMessageRow>(
    `SELECT ${CHAT_MESSAGE_COLUMNS}
     FROM chat_messages
     WHERE scan_id = $1
     ORDER BY created_at DESC, CASE WHEN sender = 'assistant' THEN 0 ELSE 1 END ASC, id DESC
     LIMIT $2`,
    [scanId, limit],
  );

  return rowsResult.rows.map(mapChatMessageRow).reverse();
}

export async function insertMessagePair(
  client: PoolClient,
  input: InsertMessagePairInput,
): Promise<{ userMessage: ChatMessageRecord; assistantMessage: ChatMessageRecord }> {
  const userResult = await client.query<ChatMessageRow>(
    `INSERT INTO chat_messages (scan_id, sender, message_text, citations_json, is_refusal, created_at)
     VALUES ($1, 'user', $2, '[]'::jsonb, FALSE, clock_timestamp())
     RETURNING ${CHAT_MESSAGE_COLUMNS}`,
    [input.scanId, input.userText],
  );

  const assistantResult = await client.query<ChatMessageRow>(
    `INSERT INTO chat_messages (scan_id, sender, message_text, citations_json, is_refusal, created_at)
     VALUES ($1, 'assistant', $2, $3::jsonb, $4, clock_timestamp())
     RETURNING ${CHAT_MESSAGE_COLUMNS}`,
    [
      input.scanId,
      input.assistantText,
      JSON.stringify(input.assistantCitations),
      input.isRefusal,
    ],
  );

  return {
    userMessage: mapChatMessageRow(userResult.rows[0]),
    assistantMessage: mapChatMessageRow(assistantResult.rows[0]),
  };
}
