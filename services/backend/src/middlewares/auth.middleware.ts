import type { Request, Response, NextFunction } from 'express';
import * as userRepository from '../repositories/user.repository';
import { UnauthorizedError } from '../utils/errors.util';
import { verifyAccessToken } from '../utils/jwt.util';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Bearer authorization token', 'UNAUTHORIZED');
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedError('Empty Bearer authorization token', 'UNAUTHORIZED');
    }

    const payload = verifyAccessToken(token);
    const user = await userRepository.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedError('Account associated with token no longer exists', 'UNAUTHORIZED');
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    next();
  } catch (err) {
    next(err);
  }
}
