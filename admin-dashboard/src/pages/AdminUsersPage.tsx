import { Check, Copy, LogIn, Trash2, UserPlus, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  backendLogin,
  clearBackendSession,
  createBackendUser,
  deleteBackendUser,
  fetchUsers,
  getBackendBaseUrl,
  getBackendToken,
  getBackendUser,
  setBackendBaseUrl,
  type BackendUser,
  type ManagedUser,
} from '../api/backendApi';

export function AdminUsersPage() {
  const [apiUrl, setApiUrl] = useState(getBackendBaseUrl());
  const [backendUser, setBackendUser] = useState<BackendUser | null>(getBackendUser());
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'agronomist' | 'admin' | 'farmer'>('agronomist');
  const [creating, setCreating] = useState(false);

  const specialistUrl = `${window.location.origin}/specialist/triage`;
  const hasAdminToken = Boolean(getBackendToken()) && backendUser?.role === 'admin';

  const loadUsers = async () => {
    if (!getBackendToken()) return;
    setLoading(true);
    setError(null);
    try {
      setUsers(await fetchUsers());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hasAdminToken) void loadUsers();
  }, [hasAdminToken]);

  const handleAdminSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      setBackendBaseUrl(apiUrl);
      const u = await backendLogin(loginEmail, loginPassword);
      if (u.role !== 'admin') {
        clearBackendSession();
        throw new Error('Admin account required to create or manage specialist users.');
      }
      setBackendUser(u);
      setLoginPassword('');
      await loadUsers();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await createBackendUser({
        name: name.trim(),
        email: email.trim(),
        password,
        role,
      });
      setSuccess(`Created ${created.role} account for ${created.email}.`);
      setName('');
      setEmail('');
      setPassword('');
      await loadUsers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (userId: string) => {
    setError(null);
    try {
      await deleteBackendUser(userId);
      await loadUsers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete user.');
    }
  };

  const handleCopyPortal = async () => {
    await navigator.clipboard.writeText(specialistUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!hasAdminToken) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Admin Backend Sign-In</h2>
            <p className="text-xs text-slate-500">
              Sign in with your Backend <strong>admin</strong> account to create Agricultural Specialist logins.
            </p>
          </div>
        </div>
        <form onSubmit={handleAdminSignIn} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Backend API Base URL</label>
            <input
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="http://<EC2-IP>:3000/api/v1"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Admin Email</label>
            <input
              type="email"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>
          {authError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {authError}
            </p>
          )}
          <button type="submit" className="btn-primary w-full justify-center">
            <LogIn className="h-4 w-4" />
            Connect Admin Account
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
        <div>
          <strong>Separate Specialist Portal Link:</strong>{' '}
          <code className="rounded bg-white px-1.5 py-0.5">{specialistUrl}</code>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyPortal()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied!' : 'Copy Specialist URL'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <UserPlus className="h-4 w-4 text-brand-700" />
            Create Specialist / User Account
          </h3>
          <form onSubmit={handleCreate} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Selam Tesfaye"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
                minLength={2}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="selam@extension.gov.et"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Temporary Password (min 8 chars)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
                minLength={8}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'agronomist' | 'admin' | 'farmer')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="agronomist">Agricultural Specialist (agronomist)</option>
                <option value="admin">Administrator (admin)</option>
                <option value="farmer">Farmer (farmer)</option>
              </select>
            </div>
            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
            {success && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{success}</p>}
            <button type="submit" disabled={creating} className="btn-primary w-full justify-center">
              {creating ? 'Creating...' : 'Create Account'}
            </button>
          </form>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Platform Accounts ({users.length})
            </h3>
            <span className="text-xs text-slate-500">{loading ? 'Loading...' : backendUser?.email}</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Email</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        u.role === 'agronomist'
                          ? 'bg-emerald-100 text-emerald-800'
                          : u.role === 'admin'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {u.id !== backendUser?.id && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(u.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Delete user"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
