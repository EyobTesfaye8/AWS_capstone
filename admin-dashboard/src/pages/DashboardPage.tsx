import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  FileUp,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ragService } from '../api/service';
import { CropBadge, DocTypeBadge, StatusBadge } from '../components/Badges';
import { StatCard } from '../components/StatCard';
import { ErrorState, LoadingState } from '../components/StateViews';
import { CROP_CATEGORIES, formatBytes, formatDate } from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useAsyncData } from '../hooks/useAsyncData';

const STATUS_COLORS: Record<string, string> = {
  INDEXED: '#16a34a',
  PROCESSING: '#f59e0b',
  UPLOADED: '#64748b',
  FAILED: '#dc2626',
};

export function DashboardPage() {
  const { settings } = useSettings();
  const { data, loading, error, refetch } = useAsyncData(
    () => ragService.getDashboardStatistics(),
    [settings.use_mock_api, settings.api_base_url],
  );

  if (loading) return <LoadingState message="Loading knowledge base analytics..." />;
  if (error || !data) {
    return (
      <ErrorState
        message={error ?? 'No statistics returned from backend.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const totalForStatus = Math.max(
    1,
    data.indexing_status.reduce((acc, item) => acc + item.count, 0),
  );

  return (
    <div className="space-y-6">
      {settings.use_mock_api && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <strong>Mock API Mode Active:</strong> Metrics reflect the 7 real PDFs discovered in{' '}
            <code className="rounded bg-amber-100/80 px-1 py-0.5">rag/data/</code> with simulated
            chunk, image, and embedding counts. Switch to Live FastAPI in Settings once backend
            endpoints are running.
          </p>
          <Link
            to="/settings"
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-900 underline underline-offset-2"
          >
            Configure API
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard
          label="Total PDF Documents"
          value={data.total_documents}
          hint="Across 5 target crops"
          icon={<FileText className="h-5 w-5" />}
          tone="green"
        />
        <StatCard
          label="Extracted Text Chunks"
          value={data.total_chunks}
          hint={`${settings.chunk_size} / ${settings.chunk_overlap} overlap`}
          icon={<Layers className="h-5 w-5" />}
          tone="blue"
        />
        <StatCard
          label="Extracted Images"
          value={data.total_images}
          hint={
            data.total_tables !== undefined
              ? `${data.total_tables} extracted tables`
              : 'Figures & diagrams'
          }
          icon={<ImageIcon className="h-5 w-5" />}
          tone="slate"
        />
        <StatCard
          label="Indexed Documents"
          value={data.total_indexed_documents}
          hint={`${Math.round((data.total_indexed_documents / Math.max(1, data.total_documents)) * 100)}% complete`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Failed Documents"
          value={data.failed_documents}
          hint="Requires review or retry"
          icon={<AlertOctagon className="h-5 w-5" />}
          tone="red"
        />
        <StatCard
          label="Total Embeddings"
          value={data.total_embeddings}
          hint="Text + image vectors"
          icon={<Cpu className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Documents by Crop</h2>
              <p className="text-xs text-slate-500">Total uploaded vs. indexed per crop category</p>
            </div>
            <Link to="/crops" className="text-xs font-medium text-brand-700 hover:underline">
              View crops
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.documents_by_crop} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="count" name="Total PDFs" fill="#1a5d40" radius={[6, 6, 0, 0]} maxBarSize={38} />
                <Bar dataKey="indexed" name="Indexed" fill="#55ad82" radius={[6, 6, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Documents by Type</h2>
              <p className="text-xs text-slate-500">Distribution across agronomic classifications</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.documents_by_type}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={130}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Bar dataKey="count" name="Documents" radius={[0, 6, 6, 0]} maxBarSize={24}>
                  {data.documents_by_type.map((_, idx) => (
                    <Cell
                      key={`cell-${idx}`}
                      fill={CROP_CATEGORIES[idx % CROP_CATEGORIES.length].color}
                      fillOpacity={0.85}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Charts row 2: Processing activity + KB status */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="card p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Processing Activity</h2>
              <p className="text-xs text-slate-500">Uploads, completed index runs, and failures over time</p>
            </div>
            <Link to="/pipeline" className="text-xs font-medium text-brand-700 hover:underline">
              Open pipeline
            </Link>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.processing_activity} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="indexedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1a5d40" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#1a5d40" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="uploadedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="uploaded"
                  name="Uploaded"
                  stroke="#2563eb"
                  fill="url(#uploadedGrad)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="indexed"
                  name="Indexed"
                  stroke="#1a5d40"
                  fill="url(#indexedGrad)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="failed"
                  name="Failed"
                  stroke="#dc2626"
                  fillOpacity={0}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Knowledge Base Indexing Status</h2>
            <p className="text-xs text-slate-500">Current document lifecycle distribution</p>
          </div>

          <div className="flex-1 space-y-4">
            {data.indexing_status.map((item) => {
              const pct = Math.round((item.count / totalForStatus) * 100);
              return (
                <div key={item.status}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="tabular-nums text-slate-500">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: STATUS_COLORS[item.status] ?? '#64748b',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex gap-2 border-t border-slate-100 pt-4">
            <Link to="/upload" className="btn-primary flex-1 text-xs">
              <FileUp className="h-3.5 w-3.5" />
              Upload PDF
            </Link>
            <Link to="/rag-testing" className="btn-secondary flex-1 text-xs">
              Test RAG
            </Link>
          </div>
        </section>
      </div>

      {/* Recent uploads table */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent Uploaded Documents</h2>
            <p className="text-xs text-slate-500">Latest PDF additions to the agricultural repository</p>
          </div>
          <Link to="/documents" className="text-xs font-medium text-brand-700 hover:underline">
            View all documents
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Document</th>
                <th className="px-4 py-3">Crop</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-4 py-3">Chunks / Images</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {data.recent_documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-slate-900">{doc.title}</div>
                    <div className="text-xs text-slate-500">{doc.filename}</div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <CropBadge crop={doc.crop} />
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <DocTypeBadge type={doc.document_type} />
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                    {formatBytes(doc.file_size_bytes)}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600">
                    {formatDate(doc.upload_date)}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                    {doc.chunk_count} / {doc.image_count}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <StatusBadge status={doc.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
