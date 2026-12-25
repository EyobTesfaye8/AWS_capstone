import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ragService } from '../api/service';
import { CropBadge, StatusBadge } from '../components/Badges';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { PROCESSING_STAGES, formatDateTime, formatDuration } from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import type { DocumentMetadata, ProcessingStatusResponse } from '../types/rag';

export function ProcessingPipelinePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings } = useSettings();
  const { toast } = useToast();

  const [documents, setDocuments] = useState<DocumentMetadata[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ProcessingStatusResponse>>({});
  const [selectedId, setSelectedId] = useState<string>(searchParams.get('doc') ?? '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [pollingActive, setPollingActive] = useState(true);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const docs = await ragService.listDocuments({ sort_by: 'upload_date_desc' });
      setDocuments(docs);

      const statusEntries = await Promise.all(
        docs.map(async (d) => {
          try {
            const st = await ragService.getProcessingStatus(d.id);
            return [d.id, st] as const;
          } catch {
            return null;
          }
        }),
      );

      const map: Record<string, ProcessingStatusResponse> = {};
      for (const entry of statusEntries) {
        if (entry) map[entry[0]] = entry[1];
      }
      setStatuses(map);

      if (!selectedId && docs.length > 0) {
        const preferred =
          docs.find((d) => d.status === 'PROCESSING') ??
          docs.find((d) => d.status === 'FAILED') ??
          docs[0];
        setSelectedId(preferred.id);
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Failed to load pipeline.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.use_mock_api, settings.api_base_url]);

  useEffect(() => {
    if (!pollingActive) return;
    const hasActive = documents.some((d) => d.status === 'PROCESSING');
    const intervalMs = hasActive ? 1500 : 6000;
    const id = window.setInterval(() => {
      void loadAll(true);
    }, intervalMs);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollingActive, documents, selectedId]);

  const handleRetryOrStart = async (docId: string, title: string) => {
    setRetryingId(docId);
    try {
      const next = await ragService.processDocument(docId, {
        chunk_size: settings.chunk_size,
        chunk_overlap: settings.chunk_overlap,
      });
      setStatuses((prev) => ({ ...prev, [docId]: next }));
      setSelectedId(docId);
      toast({
        title: 'Pipeline triggered',
        description: `Processing started for "${title}".`,
        variant: 'info',
      });
      await loadAll(true);
    } catch (err) {
      toast({
        title: 'Could not start pipeline',
        description: err instanceof Error ? err.message : 'Unknown error.',
        variant: 'error',
      });
    } finally {
      setRetryingId(null);
    }
  };

  if (loading) return <LoadingState message="Loading processing pipeline status..." />;
  if (error) return <ErrorState message={error} onRetry={() => void loadAll(false)} />;
  if (documents.length === 0) {
    return (
      <EmptyState
        title="No documents in pipeline"
        description="Upload a PDF document to track its 8-stage multimodal ingestion pipeline."
      />
    );
  }

  const activeDoc = documents.find((d) => d.id === selectedId) ?? documents[0];
  const activeStatus = statuses[activeDoc.id];

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <span
              className={`h-2 w-2 rounded-full ${
                pollingActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
              }`}
            />
            {pollingActive ? 'Auto-polling active (FastAPI status)' : 'Polling paused'}
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Chunking: <strong>{settings.chunk_size}</strong> chars /{' '}
            <strong>{settings.chunk_overlap}</strong> overlap
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Models: <strong>{settings.text_embedding_model}</strong> +{' '}
            <strong>CLIP/SigLIP</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPollingActive((p) => !p)}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            {pollingActive ? 'Pause Polling' : 'Resume Polling'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Document Queue */}
        <section className="card overflow-hidden xl:col-span-1">
          <div className="border-b border-slate-200 px-4 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Document Queue</h2>
            <p className="text-xs text-slate-500">Select a document to inspect stage progress</p>
          </div>
          <ul className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto">
            {documents.map((doc) => {
              const st = statuses[doc.id];
              const isSelected = doc.id === activeDoc.id;
              return (
                <li key={doc.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(doc.id);
                      setSearchParams({ doc: doc.id });
                    }}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-brand-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-1 text-sm font-medium text-slate-900">{doc.title}</p>
                      <StatusBadge status={st?.status ?? doc.status} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <CropBadge crop={doc.crop} />
                      <span className="tabular-nums font-medium">
                        {st?.progress_percent ?? 0}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          (st?.status ?? doc.status) === 'FAILED'
                            ? 'bg-red-500'
                            : (st?.status ?? doc.status) === 'INDEXED'
                              ? 'bg-emerald-500'
                              : (st?.status ?? doc.status) === 'PROCESSING'
                                ? 'bg-amber-500'
                                : 'bg-slate-300'
                        }`}
                        style={{ width: `${st?.progress_percent ?? 0}%` }}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Active 8-Stage Timeline */}
        <section className="card p-6 xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold text-slate-900">
                  {activeDoc.title}
                </h2>
                <StatusBadge status={activeStatus?.status ?? activeDoc.status} />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {activeDoc.filename} · Updated{' '}
                {formatDateTime(activeStatus?.updated_at ?? activeDoc.updated_at)}
              </p>
            </div>

            <button
              type="button"
              disabled={retryingId === activeDoc.id || (activeStatus?.status === 'PROCESSING')}
              onClick={() => void handleRetryOrStart(activeDoc.id, activeDoc.title)}
              className="btn-primary text-xs"
            >
              {retryingId === activeDoc.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : activeStatus?.status === 'FAILED' ? (
                <RefreshCw className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {activeStatus?.status === 'FAILED'
                ? 'Retry Processing'
                : activeStatus?.status === 'INDEXED'
                  ? 'Re-run Pipeline'
                  : activeStatus?.status === 'PROCESSING'
                    ? 'Running...'
                    : 'Start Pipeline'}
            </button>
          </div>

          {/* Summary bar */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Progress</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {activeStatus?.progress_percent ?? 0}%
              </p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    activeStatus?.status === 'FAILED'
                      ? 'bg-red-500'
                      : activeStatus?.status === 'INDEXED'
                        ? 'bg-emerald-500'
                        : 'bg-brand-600'
                  }`}
                  style={{ width: `${activeStatus?.progress_percent ?? 0}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Processing Time</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {formatDuration(activeStatus?.processing_time_ms)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Total elapsed duration</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Current Stage</p>
              <p className="mt-1 text-base font-semibold text-brand-800">
                {PROCESSING_STAGES.find((s) => s.key === activeStatus?.current_stage)?.label ??
                  'Uploaded'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">8-stage multimodal workflow</p>
            </div>
          </div>

          {activeStatus?.error_message && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="flex-1">
                <p className="font-semibold">Pipeline Error Details</p>
                <p className="mt-0.5">{activeStatus.error_message}</p>
              </div>
            </div>
          )}

          {/* Stages list */}
          <ol className="mt-6 space-y-3">
            {PROCESSING_STAGES.map((stageMeta, idx) => {
              const stageState = activeStatus?.stages.find((s) => s.key === stageMeta.key);
              const status = stageState?.status ?? 'pending';

              return (
                <li
                  key={stageMeta.key}
                  className={`flex items-start gap-3.5 rounded-xl border p-3.5 transition-colors ${
                    status === 'active'
                      ? 'border-amber-300 bg-amber-50/50'
                      : status === 'failed'
                        ? 'border-red-300 bg-red-50/50'
                        : status === 'completed'
                          ? 'border-emerald-200 bg-emerald-50/30'
                          : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {status === 'completed' && (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    )}
                    {status === 'active' && (
                      <Loader2 className="h-5 w-5 animate-spin text-amber-600" />
                    )}
                    {status === 'failed' && <AlertCircle className="h-5 w-5 text-red-600" />}
                    {status === 'pending' && <Clock className="h-5 w-5 text-slate-300" />}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        <span className="mr-1.5 text-xs font-normal text-slate-400">
                          {idx + 1}.
                        </span>
                        {stageMeta.label}
                      </p>
                      <span className="text-xs font-medium text-slate-500 tabular-nums">
                        {stageState?.duration_ms
                          ? formatDuration(stageState.duration_ms)
                          : status === 'active'
                            ? 'In progress...'
                            : status === 'failed'
                              ? 'Failed'
                              : 'Pending'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{stageMeta.description}</p>
                    {stageState?.detail && (
                      <p className="mt-1.5 text-xs font-medium text-red-700">{stageState.detail}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}
