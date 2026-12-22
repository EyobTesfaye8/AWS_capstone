import * as userRepository from '../repositories/user.repository';
import type { UserPublic } from '../types/auth.types';
import { toPaginationMeta, type PaginationMeta } from '../validators/common.validator';
import type {
  CreateUserBody,
  ListUsersQuery,
  UpdateUserBody,
} from '../validators/user.validator';
import { ConflictError, NotFoundError } from '../utils/errors.util';
import { hashPassword } from '../utils/password.util';

export async function listUsers(
  query: ListUsersQuery,
): Promise<{ data: UserPublic[]; pagination: PaginationMeta }> {
  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await userRepository.listUsers({
    role: query.role,
    search: query.search,
    limit: query.limit,
    offset,
  });

  return {
    data: rows,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function getUserById(userId: string): Promise<UserPublic> {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new NotFoundError('User not found', 'NOT_FOUND');
  }
  return user;
}

export async function createUser(input: CreateUserBody): Promise<UserPublic> {
  const exists = await userRepository.existsByEmail(input.email);
  if (exists) {
    throw new ConflictError('An account with this email already exists', 'AUTH_EMAIL_EXISTS');
  }
  const passwordHash = await hashPassword(input.password);
  return userRepository.createUser({
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
  });
}

export async function updateUser(
  targetUserId: string,
  actingAdminId: string,
  input: UpdateUserBody,
): Promise<UserPublic> {
  const existing = await userRepository.findById(targetUserId);
  if (!existing) {
    throw new NotFoundError('User not found', 'NOT_FOUND');
  }

  if (
    targetUserId === actingAdminId &&
    input.role !== undefined &&
    input.role !== 'admin' &&
    existing.role === 'admin'
  ) {
    const adminCount = await userRepository.countAdmins();
    if (adminCount <= 1) {
      throw new ConflictError(
        'Cannot demote the last remaining admin account',
        'LAST_ADMIN_PROTECTED',
      );
    }
  }

  const updated = await userRepository.updateUser(targetUserId, input);
  if (!updated) {
    throw new NotFoundError('User not found', 'NOT_FOUND');
  }
  return updated;
}

export async function deleteUser(targetUserId: string, actingAdminId: string): Promise<void> {
  if (targetUserId === actingAdminId) {
    throw new ConflictError('Admins cannot delete their own account', 'SELF_DELETE_FORBIDDEN');
  }

  const deleted = await userRepository.deleteUser(targetUserId);
  if (!deleted) {
    throw new NotFoundError('User not found', 'NOT_FOUND');
  }
}
