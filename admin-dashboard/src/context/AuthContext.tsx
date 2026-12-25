import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { AUTH_TOKEN_KEY } from '../api/client';
import type { AdminUser } from '../types/rag';

const AUTH_USER_KEY = 'linked_farm_admin_user';

const DEFAULT_DEMO_USER: AdminUser = {
  id: 'admin-001',
  name: 'Dr. Elena Morales',
  email: 'admin@linkedfarm.ag',
  role: 'admin',
};

interface AuthContextValue {
  user: AdminUser | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readInitialUser(): AdminUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_USER_KEY);
    if (raw) return JSON.parse(raw) as AdminUser;
  } catch {
    // ignore storage errors
  }
  // Auto-seed a demo admin session so the dashboard is immediately usable during development,
  // while keeping full sign-out / ProtectedRoute / login flow ready for JWT auth.
  return DEFAULT_DEMO_USER;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(readInitialUser);

  const login = async (email: string, password: string) => {
    if (!email.trim() || !password.trim()) {
      throw new Error('Email and password are required.');
    }
    const nextUser: AdminUser = {
      id: 'admin-001',
      name: email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      email: email.trim(),
      role: 'admin',
    };
    window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(nextUser));
    // Placeholder token slot for future FastAPI JWT auth integration
    window.localStorage.setItem(AUTH_TOKEN_KEY, 'demo-session-placeholder');
    setUser(nextUser);
  };

  const logout = () => {
    window.localStorage.removeItem(AUTH_USER_KEY);
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setUser(null);
  };

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: user !== null,
      login,
      logout,
    }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
