import {
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ragService } from '../api/service';
import { resolveBackendUrl } from '../api/client';
import { CropBadge, DocTypeBadge, StatusBadge } from '../components/Badges';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import {
  CROP_CATEGORIES,
  DOCUMENT_TYPES,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
} from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import type {
  CropCategory,
  DocumentMetadata,
  DocumentType,
  ProcessingStatus,
} from '../types/rag';

const VALID_CROPS = new Set<string>(CROP_CATEGORIES.map((c) => c.value));

export function DocumentLibraryPage() {
  const [searchParams] = useSearchParams();
  const initialCropParam = searchParams.get('crop') ?? 'all';
  const initialCrop = VALID_CROPS.has(initialCropParam)
    ? (initialCropParam as CropCategory)
    : 'all';

  const { settings } = useSettings();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [documents, setDocuments] = useState<DocumentMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [cropFilter, setCropFilter] = useState<CropCategory | 'all'>(initialCrop);
  const [typeFilter, setTypeFilter] = useState<DocumentType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ProcessingStatus | 'all'>('all');
  const [sortBy, setSortBy] = useState<'upload_date_desc' | 'upload_date_asc' | 'title_asc' | 'title_desc'>(
    'upload_date_desc',
  );

  const [selectedDoc, setSelectedDoc] = useState<DocumentMetadata | null>(null);
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<DocumentMetadata | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentMetadata | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const loadDocuments = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await ragService.listDocuments({
        search,
        crop: cropFilter,
        document_type: typeFilter,
        status: statusFilter,
        sort_by: sortBy,
      });
      setDocuments(list);
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch documents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cropFilter, typeFilter, statusFilter, sortBy, settings.use_mock_api, settings.api_base_url]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDocuments();
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await ragService.deleteDocument(deleteTarget.id);
      toast({
        title: 'Document deleted',
        description: `"${deleteTarget.title}" removed from repository.`,
        variant: 'success',
      });
      setDeleteTarget(null);
      if (selectedDoc?.id === deleteTarget.id) setSelectedDoc(null);
      await loadDocuments();
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Could not delete document.',
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleReprocess = async (doc: DocumentMetadata) => {
    setReprocessingId(doc.id);
    try {
      await ragService.processDocument(doc.id, {
        chunk_size: settings.chunk_size,
        chunk_overlap: settings.chunk_overlap,
      });
      toast({
        title: 'Reprocessing started',
        description: `"${doc.title}" queued in the multimodal pipeline.`,
        variant: 'info',
      });
      await loadDocuments();
    } catch (err) {
      toast({
        title: 'Failed to trigger processing',
        description: err instanceof Error ? err.message : 'Unknown error.',
        variant: 'error',
      });
    } finally {
      setReprocessingId(null);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setCropFilter('all');
    setTypeFilter('all');
    setStatusFilter('all');
    setSortBy('upload_date_desc');
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <section className="card p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title, filename, author, or keyword..."
              className="input-field pl-9"
            />
          </div>

          <select
            value={cropFilter}
            onChange={(e) => setCropFilter(e.target.value as CropCategory | 'all')}
            className="input-field"
            aria-label="Filter by crop"
          >
            <option value="all">All Crops</option>
            {CROP_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DocumentType | 'all')}
            className="input-field"
            aria-label="Filter by document type"
          >
            <option value="all">All Document Types</option>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ProcessingStatus | 'all')}
            className="input-field"
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="INDEXED">Indexed</option>
            <option value="PROCESSING">Processing</option>
            <option value="UPLOADED">Uploaded</option>
            <option value="FAILED">Failed</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as
                  | 'upload_date_desc'
                  | 'upload_date_asc'
                  | 'title_asc'
                  | 'title_desc',
              )
            }
            className="input-field"
            aria-label="Sort documents"
          >
            <option value="upload_date_desc">Newest First</option>
            <option value="upload_date_asc">Oldest First</option>
            <option value="title_asc">Title A → Z</option>
            <option value="title_desc">Title Z → A</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{documents.length}</strong> document
            {documents.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-3">
            {(search || cropFilter !== 'all' || typeFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-brand-700 hover:underline"
              >
                Clear filters
              </button>
            )}
            <Link to="/upload" className="btn-primary px-3 py-1.5 text-xs">
              <FileUp className="h-3.5 w-3.5" />
              Upload PDF
            </Link>
          </div>
        </div>
      </section>

      {/* Table / States */}
      {loading ? (
        <LoadingState message="Loading document library..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadDocuments()} />
      ) : documents.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No matching documents found"
          description="Try adjusting your search query or filters, or upload a new agricultural research PDF."
          action={
            <button type="button" onClick={clearFilters} className="btn-secondary">
              Reset Filters
            </button>
          }
        />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Document Title</th>
                  <th className="px-3 py-3.5">Crop</th>
                  <th className="px-3 py-3.5">Type</th>
                  <th className="px-3 py-3.5">Year</th>
                  <th className="px-3 py-3.5">Size</th>
                  <th className="px-3 py-3.5">Uploaded</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-3 py-3.5 text-right">Chunks</th>
                  <th className="px-3 py-3.5 text-right">Images</th>
                  <th className="px-3 py-3.5 text-right">Vectors</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {documents.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5 max-w-[280px]">
                      <Link
                        to={`/documents/${encodeURIComponent(doc.id)}`}
                        className="text-left font-medium text-slate-900 hover:text-brand-700 hover:underline line-clamp-1 block"
                      >
                        {doc.title}
                      </Link>
                      <p className="truncate text-xs text-slate-500">
                        {doc.filename}
                        {doc.disease ? ` · ${doc.disease}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <CropBadge crop={doc.crop} />
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <DocTypeBadge type={doc.document_type} />
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {doc.publication_year}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {formatBytes(doc.file_size_bytes)}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-xs text-slate-600">
                      {formatDate(doc.upload_date)}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-right text-xs font-medium text-slate-700 tabular-nums">
                      {doc.chunk_count}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-right text-xs font-medium text-slate-700 tabular-nums">
                      {doc.image_count}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-right text-xs font-medium text-slate-700 tabular-nums">
                      {doc.embedding_count}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedDoc(doc)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Inspect details"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPdfPreviewDoc(doc)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-brand-50 hover:text-brand-700"
                          title="View original PDF"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReprocess(doc)}
                          disabled={reprocessingId === doc.id}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50"
                          title="Reprocess document"
                        >
                          <RefreshCw
                            className={`h-4 w-4 ${reprocessingId === doc.id ? 'animate-spin' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="Delete document"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {documents.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
              <span>
                Page {page} of {Math.ceil(documents.length / PAGE_SIZE)}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-secondary px-3 py-1 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page * PAGE_SIZE >= documents.length}
                  onClick={() => setPage((p) => p + 1)}
                  className="btn-secondary px-3 py-1 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Details modal */}
      <Modal
        open={selectedDoc !== null}
        title={selectedDoc?.title ?? ''}
        subtitle={selectedDoc?.filename}
        onClose={() => setSelectedDoc(null)}
        maxWidth="max-w-2xl"
        footer={
          selectedDoc && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = selectedDoc;
                  setSelectedDoc(null);
                  navigate(`/documents/${encodeURIComponent(target.id)}`);
                }}
                className="btn-secondary"
              >
                Extracted Content (7 Tabs)
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selectedDoc;
                  setSelectedDoc(null);
                  navigate(`/pipeline?doc=${encodeURIComponent(target.id)}`);
                }}
                className="btn-secondary"
              >
                Pipeline
              </button>
              <button
                type="button"
                onClick={() => setPdfPreviewDoc(selectedDoc)}
                className="btn-primary"
              >
                <FileText className="h-4 w-4" />
                View Original PDF
              </button>
            </>
          )
        }
      >
        {selectedDoc && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <CropBadge crop={selectedDoc.crop} />
              <DocTypeBadge type={selectedDoc.document_type} />
              <StatusBadge status={selectedDoc.status} />
            </div>

            {selectedDoc.description && (
              <p className="text-sm leading-relaxed text-slate-700">{selectedDoc.description}</p>
            )}

            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-slate-500">Author</p>
                <p className="mt-0.5 font-medium text-slate-900">{selectedDoc.author}</p>
              </div>
              <div>
                <p className="text-slate-500">Organization</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {selectedDoc.source_organization}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Publication Year</p>
                <p className="mt-0.5 font-medium text-slate-900">{selectedDoc.publication_year}</p>
              </div>
              <div>
                <p className="text-slate-500">Pages / File Size</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {selectedDoc.page_count} pages · {formatBytes(selectedDoc.file_size_bytes)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Uploaded</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {formatDateTime(selectedDoc.upload_date)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Processing Time</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {formatDuration(selectedDoc.processing_time_ms ?? undefined)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Text Chunks</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{selectedDoc.chunk_count}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Extracted Images</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{selectedDoc.image_count}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Total Embeddings</p>
                <p className="mt-1 text-xl font-bold text-brand-700">
                  {selectedDoc.embedding_count}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500">Backend Storage Path</p>
              <code className="mt-1 block rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800 break-all">
                {selectedDoc.storage_path}
              </code>
            </div>

            {selectedDoc.keywords.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-500">Keywords</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedDoc.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-800"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {selectedDoc.source_url && (
              <a
                href={selectedDoc.source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
              >
                Open original publication URL
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            {selectedDoc.error_message && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                <strong>Error Details:</strong> {selectedDoc.error_message}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* PDF preview modal */}
      <Modal
        open={pdfPreviewDoc !== null}
        title={`PDF Preview — ${pdfPreviewDoc?.filename ?? ''}`}
        subtitle={pdfPreviewDoc?.storage_path}
        onClose={() => setPdfPreviewDoc(null)}
        maxWidth="max-w-4xl"
      >
        {pdfPreviewDoc &&
          (pdfPreviewDoc.local_preview_url || resolveBackendUrl(pdfPreviewDoc.pdf_url) ? (
            <iframe
              title={pdfPreviewDoc.title}
              src={pdfPreviewDoc.local_preview_url || resolveBackendUrl(pdfPreviewDoc.pdf_url)}
              className="h-[65vh] w-full rounded-lg border border-slate-200"
            />
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-16 text-center">
              <FileText className="h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900">
                PDF streaming requires the FastAPI backend
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                This record is loaded from mock data referencing{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5">{pdfPreviewDoc.filename}</code>
                . When connected to FastAPI, return a signed URL or stream endpoint as{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5">pdf_url</code>. Newly uploaded
                files in Mock Mode preview immediately in-browser via Blob URL.
              </p>
            </div>
          ))}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete document?"
        description={`This will remove "${deleteTarget?.title ?? ''}" from the knowledge base metadata table, server storage path (${deleteTarget?.storage_path ?? ''}), and associated ChromaDB vectors.`}
        confirmLabel="Delete Document"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
