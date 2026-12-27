import { AlertCircle, ArrowRight, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FarmPrintLogo } from '../components/Logo';
import { isAuthProxyEnabled } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const proxyEnabled = isAuthProxyEnabled();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname || '/';

  const [email, setEmail] = useState(proxyEnabled ? '' : 'admin@farmprint.ag');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-brand-50 via-slate-50 to-emerald-50/40 px-4 py-12">
      <div className="card w-full max-w-md p-8">
        <div className="mb-6 flex justify-center">
          <FarmPrintLogo />
        </div>
        <div className="text-center">
          <h1 className="text-xl font-bold text-slate-900">Admin Console Sign In</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage FarmPrint multimodal RAG knowledge documents and embeddings.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="login-email" className="label-text">
              Admin Email
            </label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              placeholder="admin@farmprint.ag"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" className="label-text">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
              placeholder="••••••••"
              required
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Signing in...' : 'Sign In to Dashboard'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-6 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p>
            {proxyEnabled
              ? 'Protected by server-side HttpOnly session cookies. Backend admin keys never enter browser JavaScript.'
              : 'Local development mode (VITE_USE_AUTH_PROXY=false). Set VITE_USE_AUTH_PROXY=true on Vercel for secure server-side admin authentication.'}
          </p>
        </div>
      </div>
    </div>
  );
}
