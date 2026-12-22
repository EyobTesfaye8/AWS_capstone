import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { UserRole } from '../types/auth.types';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.util';

export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new ForbiddenError(
          `Role "${req.user.role}" is not permitted to access this resource`,
          'FORBIDDEN',
        ),
      );
      return;
    }

    next();
  };
}
