import * as userRepository from '../repositories/user.repository';
import type { AuthResponse, UserPublic } from '../types/auth.types';
import type { LoginBody, RegisterBody } from '../validators/auth.validator';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.util';
import { signAccessToken } from '../utils/jwt.util';
import { hashPassword, verifyPassword } from '../utils/password.util';

export async function registerFarmer(input: RegisterBody): Promise<AuthResponse> {
  const emailTaken = await userRepository.existsByEmail(input.email);
  if (emailTaken) {
    throw new ConflictError('An account with this email already exists', 'AUTH_EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(input.password);
  const user = await userRepository.createUser({
    name: input.name,
    email: input.email,
    passwordHash,
    // Public registration can never self-assign elevated roles.
    role: 'farmer',
  });

  const { token, expiresIn } = signAccessToken(user.id, user.role);
  return {
    access_token: token,
    token_type: 'Bearer',
    expires_in: expiresIn,
    user,
  };
}

export async function login(input: LoginBody): Promise<AuthResponse> {
  const userRow = await userRepository.findByEmailWithPassword(input.email);
  if (!userRow) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, userRow.password_hash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const user: UserPublic = {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
    created_at: userRow.created_at,
    updated_at: userRow.updated_at,
  };

  const { token, expiresIn } = signAccessToken(user.id, user.role);
  return {
    access_token: token,
    token_type: 'Bearer',
    expires_in: expiresIn,
    user,
  };
}

export async function getCurrentUser(userId: string): Promise<UserPublic> {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new NotFoundError('User account not found', 'NOT_FOUND');
  }
  return user;
}
