import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import type { UserRole } from '../types/auth.types';
import { UnauthorizedError } from './errors.util';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

export function signAccessToken(userId: string, role: UserRole): {
  token: string;
  expiresIn: string;
} {
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  const token = jwt.sign({ sub: userId, role }, env.JWT_SECRET, options);
  return { token, expiresIn: env.JWT_EXPIRES_IN };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      typeof (decoded as Record<string, unknown>).role !== 'string'
    ) {
      throw new UnauthorizedError('Invalid token payload', 'UNAUTHORIZED');
    }
    const role = (decoded as Record<string, unknown>).role;
    if (role !== 'farmer' && role !== 'agronomist' && role !== 'admin') {
      throw new UnauthorizedError('Invalid token role claim', 'UNAUTHORIZED');
    }
    return {
      sub: decoded.sub,
      role,
      iat: decoded.iat,
      exp: decoded.exp,
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    if (err instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError('Authentication token expired', 'TOKEN_EXPIRED');
    }
    throw new UnauthorizedError('Invalid authentication token', 'UNAUTHORIZED');
  }
}
