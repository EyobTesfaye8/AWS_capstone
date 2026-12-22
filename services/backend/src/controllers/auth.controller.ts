import type { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import type { LoginBody, RegisterBody } from '../validators/auth.validator';
import { UnauthorizedError } from '../utils/errors.util';

export async function registerHandler(req: Request, res: Response): Promise<void> {
  const body = req.validated!.body as RegisterBody;
  const result = await authService.registerFarmer(body);
  res.status(201).json({ data: result });
}

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const body = req.validated!.body as LoginBody;
  const result = await authService.login(body);
  res.status(200).json({ data: result });
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new UnauthorizedError();
  }
  const user = await authService.getCurrentUser(req.user.id);
  res.status(200).json({ data: user });
}

export function logoutHandler(_req: Request, res: Response): void {
  res.status(200).json({
    data: {
      message: 'Logged out successfully. Discard the access token on the client.',
    },
  });
}
