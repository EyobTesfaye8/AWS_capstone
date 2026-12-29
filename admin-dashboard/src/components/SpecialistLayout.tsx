import { Bot, ClipboardCheck, LogIn, LogOut, Stethoscope } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  backendLogin,
  clearBackendSession,
  getBackendBaseUrl,
  getBackendToken,
  getBackendUser,
  setBackendBaseUrl,
  type BackendUser,
} from '../api/backendApi';

const SPECIALIST_NAV = [
  { to: '/specialist/cases', label: 'Cases to Review', icon: ClipboardCheck },
  { to: '/specialist/assistant', label: 'AI Research Assistant', icon: Bot },
];

const TITLES: Record<string, { title: string; subtitle: string }> = {
  '/specialist/cases': {
    title: 'Cases to Review',
    subtitle: 'Crop photos the AI was unsure about — review, confirm or correct, and reply to the farmer',
  },
  '/specialist/assistant': {
    title: 'AI Research Assistant',
    subtitle: 'Ask the agricultural AI & Ethiopian extension guides while investigating a case',
  },
};

export function SpecialistLayout() {
  const location = useLocation();
  const [user, setUser] = useState<BackendUser | null>(() => {
    const u = getBackendUser();
    return getBackendToken() && u && (u.role === 'agronomist' || u.role === 'admin') ? u : null;
  });

  // Login form state (shown once for the whole Specialist Portal)
  const [apiUrl, setApiUrl] = useState(getBackendBaseUrl());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const meta = TITLES[location.pathname] ?? TITLES['/specialist/cases'];

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      setBackendBaseUrl(apiUrl);
      const loggedIn = await backendLogin(email, password);
      if (loggedIn.role === 'farmer') {
        clearBackendSession();
        throw new Error('Only agricultural specialist or admin accounts can access this portal.');
      }
      setUser(loggedIn);
      setPassword('');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed. Check your email, password, and API URL.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = () => {
    clearBackendSession();
    setUser(null);
  };

  // Single portal-level login gate: once signed in, the specialist gets BOTH tabs right away!
  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-slate-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-emerald-200/80 bg-white p-8 shadow-lg">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <Stethoscope className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Agricultural Specialist Portal</h1>
              <p className="text-xs text-slate-500">
                Sign in once to access Cases to Review &amp; AI Research Assistant
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="specialist@extension.gov.et"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Backend API URL</label>
              <input
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="http://<EC2-IP>:3000/api/v1"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 focus:border-emerald-600 focus:bg-white focus:outline-none"
                required
              />
            </div>
            {authError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {authError}
              </p>
            )}
            <button
              type="submit"
              disabled={signingIn}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {signingIn ? 'Signing in...' : 'Sign In to Specialist Portal'}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] text-slate-400">
            Accounts are created by your Administrator in the Admin Portal.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-emerald-50/30">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-emerald-200/80 bg-white md:flex sticky top-0 h-screen">
        <div className="flex h-16 items-center gap-2.5 border-b border-emerald-100 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
            <Stethoscope className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">Agri-AI Specialist</p>
            <p className="truncate text-[11px] text-emerald-700">Agronomist Portal</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {SPECIALIST_NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-emerald-100 p-3">
          <div className="flex items-center gap-2.5 rounded-lg bg-emerald-50 p-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-900">{user.name}</p>
              <p className="truncate text-[11px] capitalize text-emerald-700">{user.role}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-emerald-100 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">
              {meta.title}
            </h1>
            <p className="hidden truncate text-xs text-slate-500 sm:block">{meta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 md:hidden">
            {SPECIALIST_NAV.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    isActive ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700'
                  }`
                }
              >
                {label.split(' ')[0]}
              </NavLink>
            ))}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1440px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
