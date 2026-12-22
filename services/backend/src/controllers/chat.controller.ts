import type { Request, Response } from 'express';
import * as chatService from '../services/chat.service';
import type { ListChatQuery, SendChatBody } from '../validators/chat.validator';

export async function listChatMessagesHandler(req: Request, res: Response): Promise<void> {
  const { scanId } = req.validated!.params as { scanId: string };
  const query = req.validated!.query as ListChatQuery;
  const result = await chatService.listScanMessages(req.user!.id, scanId, query);
  res.status(200).json(result);
}

export async function sendChatMessageHandler(req: Request, res: Response): Promise<void> {
  const { scanId } = req.validated!.params as { scanId: string };
  const { message } = req.validated!.body as SendChatBody;
  const result = await chatService.sendScanMessage(
    req.user!.id,
    scanId,
    message,
    req.requestId,
  );
  res.status(201).json({ data: result });
}
