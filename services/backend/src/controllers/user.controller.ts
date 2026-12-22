import type { Request, Response } from 'express';
import * as userService from '../services/user.service';
import type {
  CreateUserBody,
  ListUsersQuery,
  UpdateUserBody,
} from '../validators/user.validator';

export async function listUsersHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as ListUsersQuery;
  const result = await userService.listUsers(query);
  res.status(200).json(result);
}

export async function getUserHandler(req: Request, res: Response): Promise<void> {
  const { userId } = req.validated!.params as { userId: string };
  const user = await userService.getUserById(userId);
  res.status(200).json({ data: user });
}

export async function createUserHandler(req: Request, res: Response): Promise<void> {
  const body = req.validated!.body as CreateUserBody;
  const user = await userService.createUser(body);
  res.status(201).json({ data: user });
}

export async function updateUserHandler(req: Request, res: Response): Promise<void> {
  const { userId } = req.validated!.params as { userId: string };
  const body = req.validated!.body as UpdateUserBody;
  const user = await userService.updateUser(userId, req.user!.id, body);
  res.status(200).json({ data: user });
}

export async function deleteUserHandler(req: Request, res: Response): Promise<void> {
  const { userId } = req.validated!.params as { userId: string };
  await userService.deleteUser(userId, req.user!.id);
  res.status(204).send();
}
