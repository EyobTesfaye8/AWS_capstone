import { AlertTriangle, BarChart3, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchAnalyticsOverview,
  getBackendToken,
  type DiseaseFrequencyItem,
  type RegionRiskSummary,
  type RiskAlert,
} from '../api/backendApi';
import { EthiopiaOutbreakMap } from '../components/EthiopiaOutbreakMap';

export function OutbreakAnalyticsPage() {
  const [windowDays, setWindowDays] = useState(14);
  const [diseaseFreq, setDiseaseFreq] = useState<DiseaseFrequencyItem[]>([]);
  const [regions, setRegions] = useState<RegionRiskSummary[]>([]);
  const [alerts, setAlerts] = useState<RiskAlert[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasToken = Boolean(getBackendToken());

  const loadAnalytics = async (days = windowDays) => {
    if (!getBackendToken()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAnalyticsOverview(days);
      setDiseaseFreq(res.diseaseFrequency);
      setRegions(res.regions);
      setAlerts(res.alerts);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load outbreak analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hasToken) void loadAnalytics(windowDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasToken, windowDays]);

  if (!hasToken) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <BarChart3 className="mx-auto mb-3 h-10 w-10 text-slate-400" />
        <h2 className="text-base font-semibold text-slate-900">Connect Backend First</h2>
        <p className="mt-1 text-sm text-slate-500">
          Sign in with an agronomist or admin account on the Specialist Portal to load live regional analytics.
        </p>
        <Link to="/specialist" className="btn-primary mt-4 inline-flex">
          Go to Specialist Sign-In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2 text-sm text-slate-700">
          <span>Alert window:</span>
          {[7, 14, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setWindowDays(d)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                windowDays === d ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {d} days
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics(windowDays)}
          className="btn-secondary px-3 py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Proactive Risk Alerts */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          Proactive Risk Alerts ({alerts.length})
        </h3>
        {alerts.length === 0 ? (
          <p className="text-sm text-slate-500">No pathogen spikes or weather-driven alerts right now.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {alerts.map((a, idx) => (
              <div
                key={`${a.region}-${a.type}-${idx}`}
                className={`rounded-xl border p-3.5 text-xs ${
                  a.severity === 'high'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{a.title}</span>
                  <span className="uppercase text-[10px]">{a.severity}</span>
                </div>
                <p className="mt-1 opacity-90">{a.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Disease Location Hotspot Map (OpenStreetMap + Leaflet) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">
          Disease Location Distribution Map (Ethiopia)
        </h3>
        <EthiopiaOutbreakMap regions={regions} />
      </div>

      {/* Disease Frequency Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="mb-4 text-sm font-semibold text-slate-900">Disease Frequency Distribution</h3>
        {diseaseFreq.length === 0 ? (
          <p className="text-sm text-slate-500">No scans recorded yet.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={(Array.isArray(diseaseFreq) ? diseaseFreq : []).slice(0, 10)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={60} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#15803D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Regional Risk Summary Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Regional Risk Summary</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Region</th>
              <th className="px-4 py-2.5">Total Scans</th>
              <th className="px-4 py-2.5">Diseased</th>
              <th className="px-4 py-2.5">Escalated</th>
              <th className="px-4 py-2.5">Dominant Condition</th>
              <th className="px-4 py-2.5">Avg Humidity</th>
              <th className="px-4 py-2.5">Risk Level</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {regions.map((r) => (
              <tr key={r.region}>
                <td className="px-4 py-2.5 font-medium capitalize text-slate-900">{r.region}</td>
                <td className="px-4 py-2.5">{r.total_scans}</td>
                <td className="px-4 py-2.5">{r.diseased_scans}</td>
                <td className="px-4 py-2.5">{r.escalated_scans}</td>
                <td className="px-4 py-2.5">{r.dominant_condition ?? '—'}</td>
                <td className="px-4 py-2.5">{r.avg_humidity_pct != null ? `${r.avg_humidity_pct}%` : '—'}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold uppercase text-[10px] ${
                      r.risk_level === 'high'
                        ? 'bg-red-100 text-red-800'
                        : r.risk_level === 'moderate'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {r.risk_level}
                  </span>
                </td>
              </tr>
            ))}
            {regions.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  No regional analytics data yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
