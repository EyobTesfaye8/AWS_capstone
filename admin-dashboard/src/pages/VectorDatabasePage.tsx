import {
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Database,
  FileCheck2,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { ragService } from '../api/service';
import { CropBadge, DocTypeBadge } from '../components/Badges';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatCard } from '../components/StatCard';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { CROP_CATEGORIES, formatDateTime } from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { knowledgeBaseService } from '../services/knowledgeBaseService';
import type { CropCategory } from '../types/rag';

export function VectorDatabasePage() {
  const { settings } = useSettings();
  const { toast } = useToast();
  const { data, loading, error, refetch } = useAsyncData(
    () => ragService.getVectorStoreStatistics(),
    [settings.use_mock_api, settings.api_base_url],
  );

  const [collectionFilter, setCollectionFilter] = useState<'all' | 'agricultural_text' | 'agricultural_images'>('all');
  const [cropFilter, setCropFilter] = useState<CropCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [expandedChunkId, setExpandedChunkId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'reindex' | 'rebuild' | null>(null);
  const [runningAction, setRunningAction] = useState(false);

  if (loading) return <LoadingState message="Loading vector store statistics..." />;
  if (error || !data) {
    return (
      <ErrorState
        message={error ?? 'Failed to fetch vector store statistics.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const isPinecone = data.vector_store_backend === 'pinecone';
  const countsAvailable = data.vector_counts_available !== false;
  const migration = data.migration_status ?? null;
  const backendLabel = isPinecone
    ? 'Pinecone'
    : data.vector_store_backend === 'chromadb'
      ? 'ChromaDB'
      : 'Local Store';

  const filteredChunks = data.sample_chunks.filter((chunk) => {
    if (collectionFilter !== 'all' && chunk.collection !== collectionFilter) return false;
    if (cropFilter !== 'all' && chunk.crop !== cropFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        chunk.text.toLowerCase().includes(q) ||
        chunk.document_title.toLowerCase().includes(q) ||
        chunk.chunk_id.toLowerCase().includes(q) ||
        (chunk.section ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const runKbAction = async () => {
    if (!confirmAction) return;
    setRunningAction(true);
    try {
      if (confirmAction === 'reindex') {
        const res = await knowledgeBaseService.reindexAll();
        toast({
          title: 'Reindexing started',
          description: `Queued ${res.queued_count} document(s) for background reindexing.`,
          variant: 'success',
        });
      } else {
        const res = await knowledgeBaseService.rebuildEmbeddings();
        toast({
          title: 'Embedding rebuild started',
          description: `Rebuilding vectors for ${res.rebuilding_count} document(s).`,
          variant: 'success',
        });
      }
      setConfirmAction(null);
      await refetch();
    } catch (err) {
      toast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Could not run knowledge base action.',
        variant: 'error',
      });
    } finally {
      setRunningAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live backend & admin actions bar */}
      {!settings.use_mock_api && (
        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              Backend: <code className="font-mono">{data.vector_store_backend || 'connected'}</code>
            </span>
            {data.connected !== undefined && data.connected !== null && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  data.connected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {data.connected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            )}
            {data.is_fallback && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                Local fallback active
              </span>
            )}
            {isPinecone && data.text_index_name && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-700">
                Text: {data.text_index_name} ({data.text_dimension ?? '?'}d)
              </span>
            )}
            {isPinecone && data.image_index_name && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-700">
                Images: {data.image_index_name} ({data.image_dimension ?? '?'}d)
              </span>
            )}
            {migration && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  migration.status === 'completed'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : migration.status === 'completed_with_errors'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-slate-100 text-slate-700'
                }`}
              >
                Migration: {migration.status} ({migration.text_migrated ?? 0}T / {migration.image_migrated ?? 0}I)
              </span>
            )}
            {data.ocr_provider && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-700">
                OCR: {data.ocr_provider}
              </span>
            )}
            {data.llm_provider && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-700">
                LLM: {data.llm_provider}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void refetch()}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Check Status
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('reindex')}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reindex All
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('rebuild')}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Rebuild Embeddings
            </button>
          </div>
        </div>
      )}

      {/* Backend error alert (sanitized server-side; never exposes secrets) */}
      {data.last_error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <span className="font-semibold">Vector store diagnostic:</span> {data.last_error}
        </div>
      )}

      {/* Top KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Text Vectors"
          value={countsAvailable ? data.total_text_vectors : 'N/A'}
          hint={
            isPinecone && data.text_index_name
              ? `Index: ${data.text_index_name}`
              : 'Collection: agricultural_text'
          }
          icon={<Database className="h-5 w-5" />}
          tone="green"
        />
        <StatCard
          label="Total Image Vectors"
          value={countsAvailable ? data.total_image_vectors : 'N/A'}
          hint={
            isPinecone && data.image_index_name
              ? `Index: ${data.image_index_name}`
              : 'Collection: agricultural_images'
          }
          icon={<ImageIcon className="h-5 w-5" />}
          tone="blue"
        />
        <StatCard
          label="Indexed Documents"
          value={data.indexed_document_count}
          hint={`Chunk ${data.chunk_config.chunk_size} / ${data.chunk_config.chunk_overlap}`}
          icon={<FileCheck2 className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Last Indexing Time"
          value={new Date(data.last_indexing_time).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
          hint={new Date(data.last_indexing_time).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          icon={<Clock className="h-5 w-5" />}
          tone="slate"
        />
      </div>

      {/* Collection cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {data.collections.map((col) => (
          <section key={col.name} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                    col.modality === 'text'
                      ? 'bg-brand-50 text-brand-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {col.modality === 'text' ? (
                    <Database className="h-5 w-5" />
                  ) : (
                    <ImageIcon className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="font-mono text-sm font-bold text-slate-900">
                    {isPinecone
                      ? (col.modality === 'text' ? data.text_index_name : data.image_index_name) || col.name
                      : col.name}
                  </h2>
                  <p className="text-xs capitalize text-slate-500">
                    {backendLabel} {col.modality} index
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {col.is_fallback !== undefined && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      col.is_fallback
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {col.is_fallback ? 'FALLBACK' : 'REAL'}
                  </span>
                )}
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                  {col.distance_metric.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-4">
              <div>
                <p className="text-slate-500">Vectors</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                  {countsAvailable ? col.total_vectors.toLocaleString() : 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Dimensions</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                  {col.vector_dimensions}
                </p>
              </div>
              <div className="col-span-2">
                <p className="flex items-center gap-1 text-slate-500">
                  <Cpu className="h-3 w-3" />
                  Embedding Model
                </p>
                <p className="mt-0.5 truncate font-mono text-xs font-semibold text-slate-900">
                  {col.embedding_model}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-slate-500">
              Last updated: {formatDateTime(col.last_indexed_at)} · Binary files are stored on disk
              and referenced only via metadata paths.
            </p>
          </section>
        ))}
      </div>

      {/* Chunk Inspector */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Document Chunk & Metadata Inspector
              </h2>
              <p className="text-xs text-slate-500">
                Inspect stored chunks, VLM image captions, page numbers, and attached metadata.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search chunk text or ID..."
                  className="input-field py-1.5 pl-8 text-xs"
                />
              </div>
              <select
                value={collectionFilter}
                onChange={(e) =>
                  setCollectionFilter(
                    e.target.value as 'all' | 'agricultural_text' | 'agricultural_images',
                  )
                }
                className="input-field py-1.5 text-xs"
              >
                <option value="all">All Collections</option>
                <option value="agricultural_text">agricultural_text</option>
                <option value="agricultural_images">agricultural_images</option>
              </select>
              <select
                value={cropFilter}
                onChange={(e) => setCropFilter(e.target.value as CropCategory | 'all')}
                className="input-field py-1.5 text-xs"
              >
                <option value="all">All Crops</option>
                {CROP_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {filteredChunks.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No chunks match your filter"
              description="Clear search filters or index more documents to inspect vector chunks."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredChunks.map((chunk) => {
              const isOpen = expandedChunkId === chunk.chunk_id;
              return (
                <div key={chunk.chunk_id} className="p-4 transition-colors hover:bg-slate-50/70">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                        {chunk.chunk_id}
                      </code>
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                          chunk.collection === 'agricultural_text'
                            ? 'bg-brand-50 text-brand-800'
                            : 'bg-blue-50 text-blue-800'
                        }`}
                      >
                        {chunk.collection}
                      </span>
                      <CropBadge crop={chunk.crop} />
                      <DocTypeBadge type={chunk.document_type} />
                      <span className="text-xs text-slate-500">Page {chunk.page_number}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedChunkId(isOpen ? null : chunk.chunk_id)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                    >
                      {isOpen ? 'Hide metadata' : 'Inspect metadata'}
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <p className="mt-2 text-xs font-medium text-slate-700">
                    {chunk.document_title}
                    {chunk.section && <span className="text-slate-400"> · {chunk.section}</span>}
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{chunk.text}</p>

                  {chunk.image_path && (
                    <p className="mt-2 font-mono text-[11px] text-slate-500">
                      Image ref: {chunk.image_path}
                    </p>
                  )}

                  {isOpen && (
                    <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-emerald-200">
                      {JSON.stringify(
                        {
                          chunk_id: chunk.chunk_id,
                          document_id: chunk.document_id,
                          collection: chunk.collection,
                          crop: chunk.crop,
                          document_type: chunk.document_type,
                          page_number: chunk.page_number,
                          section: chunk.section,
                          source: chunk.source,
                          image_caption: chunk.image_caption,
                          image_path: chunk.image_path,
                          token_count: chunk.token_count,
                          created_at: chunk.created_at,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === 'rebuild' ? 'Rebuild all embeddings?' : 'Reindex all documents?'}
        description={
          confirmAction === 'rebuild'
            ? 'This removes existing document vectors and regenerates all text and image embeddings in the background.'
            : 'This queues all uploaded documents for fresh extraction, chunking, and vector indexing in the background.'
        }
        confirmLabel={confirmAction === 'rebuild' ? 'Rebuild Embeddings' : 'Start Reindex'}
        variant={confirmAction === 'rebuild' ? 'danger' : 'primary'}
        loading={runningAction}
        onConfirm={() => void runKbAction()}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
