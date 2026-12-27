import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AUTH_TOKEN_KEY, isAuthProxyEnabled } from '../api/client';
import type { AdminUser } from '../types/rag';

const AUTH_USER_KEY = 'farmprint_admin_user';

const DEFAULT_DEMO_USER: AdminUser = {
  id: 'admin-001',
  name: 'Dr. Elena Morales',
  email: 'admin@farmprint.ag',
  role: 'admin',
};

interface AuthContextValue {
  user: AdminUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readInitialUser(): AdminUser | null {
  if (isAuthProxyEnabled()) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTH_USER_KEY);
    if (raw) return JSON.parse(raw) as AdminUser;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_DEMO_USER;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const proxyEnabled = isAuthProxyEnabled();
  const [user, setUser] = useState<AdminUser | null>(readInitialUser);
  const [isLoading, setIsLoading] = useState<boolean>(proxyEnabled);

  useEffect(() => {
    // Clean up any legacy placeholder token so it is never sent to FastAPI.
    if (window.localStorage.getItem(AUTH_TOKEN_KEY) === 'demo-session-placeholder') {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }

    if (!proxyEnabled) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json()) as { user?: AdminUser };
        return data.user ?? null;
      })
      .then((nextUser) => {
        if (!cancelled) setUser(nextUser);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [proxyEnabled]);

  const login = async (email: string, password: string) => {
    if (!email.trim() || !password) {
      throw new Error('Email and password are required.');
    }

    if (proxyEnabled) {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: AdminUser; detail?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.detail || 'Invalid admin email or password.');
      }
      setUser(data.user);
      return;
    }

    const nextUser: AdminUser = {
      id: 'admin-001',
      name: email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      email: email.trim(),
      role: 'admin',
    };
    window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(nextUser));
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setUser(nextUser);
  };

  const logout = async () => {
    if (proxyEnabled) {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    }
    window.localStorage.removeItem(AUTH_USER_KEY);
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setUser(null);
  };

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      login,
      logout,
    }),
    [user, isLoading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
