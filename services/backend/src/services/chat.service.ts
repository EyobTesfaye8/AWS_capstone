import { env } from '../config/env';
import { withTransaction } from '../db/pool';
import * as chatMessageRepository from '../repositories/chat-message.repository';
import * as scanRepository from '../repositories/scan.repository';
import { ADVISORY_DISCLAIMER, type ChatMessageRecord } from '../types/scan.types';
import { NotFoundError } from '../utils/errors.util';
import type { ListChatQuery } from '../validators/chat.validator';
import { toPaginationMeta, type PaginationMeta } from '../validators/common.validator';
import * as agentClient from './agent-client.service';
import * as ragClient from './rag-client.service';

export interface SendChatMessageResult {
  user_message: ChatMessageRecord;
  assistant_message: ChatMessageRecord;
  refusal_reason: string | null;
  advisory_disclaimer: string;
}

export async function listScanMessages(
  userId: string,
  scanId: string,
  query: ListChatQuery,
): Promise<{ data: ChatMessageRecord[]; pagination: PaginationMeta }> {
  const context = await scanRepository.findScanWithFarmForFarmer(scanId, userId);
  if (!context) {
    throw new NotFoundError('Scan not found', 'NOT_FOUND');
  }

  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await chatMessageRepository.listMessagesByScan(
    scanId,
    query.limit,
    offset,
  );

  return {
    data: rows,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function sendScanMessage(
  userId: string,
  scanId: string,
  message: string,
  requestId?: string,
): Promise<SendChatMessageResult> {
  const context = await scanRepository.findScanWithFarmForFarmer(scanId, userId);
  if (!context) {
    throw new NotFoundError('Scan not found', 'NOT_FOUND');
  }

  const [recentMessages, ragPassages] = await Promise.all([
    chatMessageRepository.getRecentMessages(scanId, env.CHAT_HISTORY_LIMIT),
    ragClient.tryRetrievePassagesForAgent(
      {
        q: `${context.scan.detected_crop ?? context.farm.crop_type} ${context.scan.cv_label} ${message}`.slice(
          0,
          300,
        ),
        crop: context.scan.detected_crop ?? context.farm.crop_type,
        condition: context.scan.cv_label,
        growth_stage: context.farm.planting_stage ?? undefined,
        top_k: 5,
      },
      requestId,
    ),
  ]);

  const agentResponse = await agentClient.sendFollowUpChat(
    {
      scan_id: context.scan.id,
      farm_id: context.scan.farm_id,
      scan_context: {
        farm_region: context.farm.region,
        crop_type: context.farm.crop_type,
        planting_stage: context.farm.planting_stage,
        farmer_notes: context.scan.farmer_notes,
      },
      cv_result: {
        label: context.scan.cv_label,
        category: context.scan.cv_category,
        confidence: context.scan.confidence,
        crop: context.scan.detected_crop,
        bounding_boxes: context.scan.bounding_boxes_json,
      },
      rag_result: { passages: ragPassages },
      weather: context.scan.weather_json,
      treatment_plan: context.scan.treatment_plan_json,
      citations: context.scan.citations_json,
      history: recentMessages.map((msg) => ({
        sender: msg.sender,
        message_text: msg.message_text,
      })),
      message,
    },
    requestId,
  );

  const { userMessage, assistantMessage } = await withTransaction((client) =>
    chatMessageRepository.insertMessagePair(client, {
      scanId,
      userText: message,
      assistantText: agentResponse.reply,
      assistantCitations: agentResponse.refused ? [] : agentResponse.citations,
      isRefusal: agentResponse.refused,
    }),
  );

  return {
    user_message: userMessage,
    assistant_message: assistantMessage,
    refusal_reason: agentResponse.refused ? agentResponse.refusal_reason : null,
    advisory_disclaimer: ADVISORY_DISCLAIMER,
  };
}
