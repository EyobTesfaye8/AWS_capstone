import { Bot, ClipboardCheck, LogOut, Stethoscope } from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clearBackendSession, getBackendUser } from '../api/backendApi';

const SPECIALIST_NAV = [
  { to: '/specialist/triage', label: 'Escalated Case Review', icon: ClipboardCheck },
  { to: '/specialist/assistant', label: 'AI Research Assistant', icon: Bot },
];

const TITLES: Record<string, { title: string; subtitle: string }> = {
  '/specialist/triage': {
    title: 'Escalated Case Review (Triage)',
    subtitle: 'Review low-confidence crop scans, translate farmer notes (AWS), and send verified diagnoses',
  },
  '/specialist/assistant': {
    title: 'AI Research Assistant',
    subtitle: 'Consult FarmPrint RAG (Gemini + Pinecone + EIAR/MoA guides) while verifying cases',
  },
};

export function SpecialistLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = getBackendUser();
  const meta = TITLES[location.pathname] ?? TITLES['/specialist/triage'];

  const handleDisconnect = () => {
    clearBackendSession();
    navigate('/specialist/triage');
    window.location.reload();
  };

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
          {user ? (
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
                onClick={handleDisconnect}
                className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <p className="px-2 py-1 text-[11px] text-slate-500">
              Sign in on Case Review with an agronomist account created by Admin.
            </p>
          )}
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
