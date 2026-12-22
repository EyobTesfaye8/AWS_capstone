export type UserRole = 'farmer' | 'agronomist' | 'admin';

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface UserRow extends UserPublic {
  password_hash: string;
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: string;
  user: UserPublic;
}
