import {
  Activity,
  BarChart3,
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Database,
  FileUp,
  FlaskConical,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Settings,
  ShieldCheck,
  Sprout,
  Stethoscope,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { FarmPrintLogo } from './Logo';

const ADMIN_NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/outbreaks', label: 'Outbreak Map & Analytics', icon: BarChart3 },
  { to: '/upload', label: 'Upload Documents', icon: FileUp },
  { to: '/documents', label: 'Document Library', icon: FolderOpen },
  { to: '/crops', label: 'Crop Categories', icon: Sprout },
  { to: '/pipeline', label: 'Processing Pipeline', icon: Activity },
  { to: '/vector-db', label: 'Vector Database', icon: Database },
  { to: '/rag-testing', label: 'RAG Testing', icon: FlaskConical },
  { to: '/settings', label: 'RAG & API Settings', icon: Settings },
];

const SPECIALIST_NAV_ITEMS = [
  { to: '/specialist/triage', label: 'Escalated Case Review', icon: ClipboardCheck, end: true },
  { to: '/specialist/assistant', label: 'AI Research Assistant', icon: Bot },
  { to: '/specialist/outbreaks', label: 'Regional Outbreak Map', icon: MapPin },
];

const ROUTE_TITLES: Record<string, { title: string; subtitle: string }> = {
  '/': {
    title: 'Knowledge Base Overview',
    subtitle: 'Analytics and indexing health for the FarmPrint multimodal RAG corpus',
  },
  '/upload': {
    title: 'Upload Documents',
    subtitle: 'Upload and classify agricultural research PDFs for automated RAG ingestion',
  },
  '/documents': {
    title: 'Document Library',
    subtitle: 'Search, filter, inspect, reprocess, and manage indexed PDF research files',
  },
  '/crops': {
    title: 'Crop Categories',
    subtitle: 'Organized storage structure across tomato, maize, potato, pepper, and apple',
  },
  '/pipeline': {
    title: 'Processing Pipeline',
    subtitle: 'Monitor the 8-stage PDF extraction, chunking, embedding, and ChromaDB indexing flow',
  },
  '/vector-db': {
    title: 'Vector Database',
    subtitle: 'Inspect ChromaDB collections, embedding models, and stored document chunks',
  },
  '/rag-testing': {
    title: 'RAG Testing Interface',
    subtitle: 'Test text and image-based retrieval with separated evidence and generated answers',
  },
  '/specialist/triage': {
    title: 'Specialist Portal — Escalated Case Review',
    subtitle: 'Review low-confidence AI scans, translate farmer notes (AWS Amharic), and issue verified diagnoses',
  },
  '/specialist/assistant': {
    title: 'Specialist Portal — AI Research Assistant',
    subtitle: 'Query FarmPrint RAG (Gemini + Pinecone + EIAR/MoA guides) to verify treatments before responding',
  },
  '/specialist/outbreaks': {
    title: 'Specialist Portal — Regional Outbreak Map',
    subtitle: 'Track live disease hotspots, weather-driven risk alerts, and regional summaries across Ethiopia',
  },
  '/triage': {
    title: 'Agronomist Specialist Triage',
    subtitle: 'Review escalated low-confidence crop scans, confirm or correct diagnoses, and resolve cases',
  },
  '/outbreaks': {
    title: 'Outbreak Analytics & Risk Alerts',
    subtitle: 'Regional disease frequency, humidity/rain outbreak alerts, and pathogen spike monitoring',
  },
  '/settings': {
    title: 'Settings & API Integration',
    subtitle: 'Configure FastAPI endpoint, mock/live data mode, and RAG chunk parameters',
  },
};

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();

  const isSpecialistPortal = location.pathname.startsWith('/specialist');
  const activeNavItems = isSpecialistPortal ? SPECIALIST_NAV_ITEMS : ADMIN_NAV_ITEMS;
  const headerMeta = ROUTE_TITLES[location.pathname] ?? ROUTE_TITLES['/'];

  const handleSignOut = () => {
    logout();
    navigate('/login');
  };

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
      {!isCollapsed && (
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-semibold">
          <NavLink
            to="/"
            onClick={() => setMobileOpen(false)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
              !isSpecialistPortal
                ? 'bg-white text-brand-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Admin
          </NavLink>
          <NavLink
            to="/specialist/triage"
            onClick={() => setMobileOpen(false)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
              isSpecialistPortal
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Stethoscope className="h-3.5 w-3.5" />
            Specialist
          </NavLink>
        </div>
      )}
      {activeNavItems.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={() => setMobileOpen(false)}
          title={isCollapsed ? label : undefined}
          className={({ isActive }) =>
            `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-brand-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-brand-50 hover:text-brand-800'
            } ${isCollapsed ? 'justify-center px-2' : ''}`
          }
        >
          <Icon className="h-5 w-5 shrink-0" />
          {!isCollapsed && <span className="truncate">{label}</span>}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-slate-200 bg-white transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-64'
        } sticky top-0 h-screen shrink-0`}
      >
        <div
          className={`flex h-16 items-center border-b border-slate-200 px-4 ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <FarmPrintLogo collapsed={collapsed} />
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {renderNavLinks(collapsed)}

        <div className="border-t border-slate-200 p-3">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                aria-label="Expand sidebar"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                {user?.name
                  .split(' ')
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase() || 'AD'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {user?.name ?? 'Admin'}
                </p>
                <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <FarmPrintLogo />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(false)}
            <div className="border-t border-slate-200 p-3">
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-secondary w-full justify-start"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">
                {headerMeta.title}
              </h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">
                {headerMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <NavLink
              to="/settings"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                settings.use_mock_api
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
              title="Click to switch between Mock API and live FastAPI backend"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  settings.use_mock_api ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              <span className="hidden sm:inline">
                {settings.use_mock_api ? 'Mock API Mode' : 'Live FastAPI'}
              </span>
              <span className="sm:hidden">{settings.use_mock_api ? 'Mock' : 'Live'}</span>
            </NavLink>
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
