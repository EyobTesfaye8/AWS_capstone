import { query } from '../db/pool';
import type { UserPublic, UserRole, UserRow } from '../types/auth.types';

const PUBLIC_USER_COLUMNS = `id, name, email, role, created_at, updated_at`;

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}

export interface ListUsersFilters {
  role?: UserRole;
  search?: string;
  limit: number;
  offset: number;
}

export interface UpdateUserInput {
  name?: string;
  role?: UserRole;
}

export async function findByEmailWithPassword(email: string): Promise<UserRow | null> {
  const result = await query<UserRow>(
    `SELECT id, name, email, password_hash, role, created_at, updated_at
     FROM users
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function findById(id: string): Promise<UserPublic | null> {
  const result = await query<UserPublic>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function existsByEmail(email: string): Promise<boolean> {
  const result = await query<{ exists: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(email) = LOWER($1)) AS exists`,
    [email],
  );
  return Boolean(result.rows[0]?.exists);
}

export async function createUser(input: CreateUserInput): Promise<UserPublic> {
  const result = await query<UserPublic>(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, LOWER($2), $3, $4)
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [input.name, input.email, input.passwordHash, input.role],
  );
  return result.rows[0];
}

export async function listUsers(
  filters: ListUsersFilters,
): Promise<{ rows: UserPublic[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.role) {
    params.push(filters.role);
    conditions.push(`role = $${params.length}`);
  }

  if (filters.search) {
    params.push(`%${filters.search}%`);
    conditions.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM users ${whereClause}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);

  const dataParams = [...params, filters.limit, filters.offset];
  const rowsResult = await query<UserPublic>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: rowsResult.rows, total };
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<UserPublic | null> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (input.name !== undefined) {
    params.push(input.name);
    sets.push(`name = $${params.length}`);
  }
  if (input.role !== undefined) {
    params.push(input.role);
    sets.push(`role = $${params.length}`);
  }

  if (sets.length === 0) {
    return findById(id);
  }

  sets.push(`updated_at = NOW()`);
  params.push(id);

  const result = await query<UserPublic>(
    `UPDATE users
     SET ${sets.join(', ')}
     WHERE id = $${params.length}
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    params,
  );
  return result.rows[0] ?? null;
}

export async function deleteUser(id: string): Promise<boolean> {
  const result = await query(`DELETE FROM users WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function countAdmins(): Promise<number> {
  const result = await query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM users WHERE role = 'admin'`,
  );
  return Number(result.rows[0]?.total ?? 0);
}
