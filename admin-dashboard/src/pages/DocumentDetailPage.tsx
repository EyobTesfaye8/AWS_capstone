import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  ScrollText,
  Table as TableIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { resolveBackendUrl } from '../api/client';
import { CropBadge, DocTypeBadge, StatusBadge } from '../components/Badges';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatBytes, formatDateTime, formatDuration } from '../constants/domain';
import { useToast } from '../context/ToastContext';
import { documentService } from '../services/documentService';
import type {
  DocumentChunkItem,
  DocumentMetadata,
  DocumentPageItem,
  ExtractedImageItem,
  ExtractedTableItem,
  ProcessingLogItem,
} from '../types/rag';

type TabKey = 'overview' | 'text' | 'images' | 'tables' | 'chunks' | 'embeddings' | 'logs';

const TABS: { key: TabKey; label: string; icon: typeof FileText }[] = [
  { key: 'overview', label: 'Overview', icon: FileText },
  { key: 'text', label: 'Extracted Text', icon: FileText },
  { key: 'images', label: 'Extracted Images', icon: ImageIcon },
  { key: 'tables', label: 'Extracted Tables', icon: TableIcon },
  { key: 'chunks', label: 'Chunks', icon: Layers },
  { key: 'embeddings', label: 'Embeddings', icon: Cpu },
  { key: 'logs', label: 'Processing Logs', icon: ScrollText },
];

export function DocumentDetailPage() {
  const { documentId = '' } = useParams();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [doc, setDoc] = useState<DocumentMetadata | null>(null);
  const [pages, setPages] = useState<DocumentPageItem[]>([]);
  const [images, setImages] = useState<ExtractedImageItem[]>([]);
  const [tables, setTables] = useState<ExtractedTableItem[]>([]);
  const [chunks, setChunks] = useState<DocumentChunkItem[]>([]);
  const [logs, setLogs] = useState<ProcessingLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reprocessing, setReprocessing] = useState(false);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [savingImageId, setSavingImageId] = useState<string | null>(null);

  const loadAll = async () => {
    if (!documentId) return;
    setLoading(true);
    setError(null);
    try {
      const [meta, pageList, imgList, tblList, chunkList, logList] = await Promise.all([
        documentService.getDocument(documentId),
        documentService.getDocumentText(documentId),
        documentService.getDocumentImages(documentId),
        documentService.getDocumentTables(documentId),
        documentService.getDocumentChunks(documentId),
        documentService.getDocumentLogs(documentId),
      ]);
      setDoc(meta);
      setPages(pageList);
      setImages(imgList);
      setTables(tblList);
      setChunks(chunkList);
      setLogs(logList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId]);

  const handleReprocess = async () => {
    if (!doc) return;
    setReprocessing(true);
    try {
      await documentService.reprocessDocument(doc.id);
      toast({
        title: 'Reprocessing started',
        description: `"${doc.title}" has been queued for multimodal re-extraction and re-indexing.`,
        variant: 'info',
      });
      await loadAll();
    } catch (err) {
      toast({
        title: 'Reprocess failed',
        description: err instanceof Error ? err.message : 'Could not reprocess document.',
        variant: 'error',
      });
    } finally {
      setReprocessing(false);
    }
  };

  const handleVerifyImage = async (img: ExtractedImageItem) => {
    const label = (labelDrafts[img.id] ?? img.verified_disease_label ?? '').trim();
    if (!label) {
      toast({
        title: 'Label required',
        description: 'Enter an expert-verified disease label before saving.',
        variant: 'error',
      });
      return;
    }
    setSavingImageId(img.id);
    try {
      const updated = await documentService.verifyImageLabel(img.id, {
        verified_disease_label: label,
        is_verified: true,
      });
      setImages((prev) => prev.map((it) => (it.id === img.id ? updated : it)));
      toast({
        title: 'Image label verified',
        description: `Saved "${label}" for page ${img.page_number}.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Verification failed',
        description: err instanceof Error ? err.message : 'Unknown error.',
        variant: 'error',
      });
    } finally {
      setSavingImageId(null);
    }
  };

  if (loading) return <LoadingState message="Loading extracted document content..." />;
  if (error || !doc) {
    return (
      <ErrorState
        message={error ?? 'Document not found.'}
        onRetry={() => void loadAll()}
      />
    );
  }

  const pdfHref = resolveBackendUrl(doc.pdf_url);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <Link
              to="/documents"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Document Library
            </Link>
            <h2 className="text-lg font-bold text-slate-900">{doc.title}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <CropBadge crop={doc.crop} />
              <DocTypeBadge type={doc.document_type} />
              <StatusBadge status={doc.status} />
              {doc.is_ethiopian_source && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  Ethiopian Source
                </span>
              )}
              {doc.disease && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Disease: {doc.disease}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {pdfHref && (
              <a
                href={pdfHref}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary text-xs"
              >
                <FileText className="h-3.5 w-3.5" />
                Open Original PDF
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleReprocess()}
              disabled={reprocessing}
              className="btn-primary text-xs"
            >
              {reprocessing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Reprocess
            </button>
          </div>
        </div>

        {/* Tab strip */}
        <div className="mt-5 flex gap-1 overflow-x-auto border-t border-slate-100 pt-3">
          {TABS.map(({ key, label, icon: Icon }) => {
            const count =
              key === 'text'
                ? pages.length
                : key === 'images'
                  ? images.length
                  : key === 'tables'
                    ? tables.length
                    : key === 'chunks'
                      ? chunks.length
                      : key === 'logs'
                        ? logs.length
                        : null;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  activeTab === key
                    ? 'bg-brand-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {count !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      activeTab === key ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <section className="card p-6 space-y-5">
          {doc.description && (
            <p className="text-sm leading-relaxed text-slate-700">{doc.description}</p>
          )}
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3 lg:grid-cols-4">
            <div><p className="text-slate-500">Document ID</p><p className="mt-0.5 font-mono font-medium text-slate-900">{doc.id}</p></div>
            <div><p className="text-slate-500">Filename</p><p className="mt-0.5 font-medium text-slate-900 break-all">{doc.filename}</p></div>
            <div><p className="text-slate-500">Author(s)</p><p className="mt-0.5 font-medium text-slate-900">{doc.author}</p></div>
            <div><p className="text-slate-500">Institution</p><p className="mt-0.5 font-medium text-slate-900">{doc.source_organization}</p></div>
            <div><p className="text-slate-500">Publication Year</p><p className="mt-0.5 font-medium text-slate-900">{doc.publication_year}</p></div>
            <div><p className="text-slate-500">License</p><p className="mt-0.5 font-medium text-slate-900">{doc.license || '—'}</p></div>
            <div><p className="text-slate-500">Pages / Size</p><p className="mt-0.5 font-medium text-slate-900">{doc.page_count} · {formatBytes(doc.file_size_bytes)}</p></div>
            <div><p className="text-slate-500">Processing Time</p><p className="mt-0.5 font-medium text-slate-900">{formatDuration(doc.processing_time_ms ?? undefined)}</p></div>
            <div><p className="text-slate-500">Uploaded</p><p className="mt-0.5 font-medium text-slate-900">{formatDateTime(doc.upload_date)}</p></div>
            <div><p className="text-slate-500">OCR Pages</p><p className="mt-0.5 font-medium text-slate-900">{doc.ocr_page_count ?? 0}</p></div>
            <div><p className="text-slate-500">Tables Extracted</p><p className="mt-0.5 font-medium text-slate-900">{doc.table_count ?? tables.length}</p></div>
            <div><p className="text-slate-500">Total Embeddings</p><p className="mt-0.5 font-bold text-brand-700">{doc.embedding_count}</p></div>
          </div>
          {doc.error_message && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <strong>Error:</strong> {doc.error_message}
            </div>
          )}
        </section>
      )}

      {activeTab === 'text' && (
        pages.length === 0 ? (
          <EmptyState title="No extracted text pages yet" description="Run document processing to extract text and OCR content." />
        ) : (
          <div className="space-y-4">
            {pages.map((p) => (
              <article key={p.page_number} className="card p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800">
                      Page {p.page_number}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                      {p.extraction_method}
                    </span>
                    {p.is_ocr && (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        OCR Generated
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-500">{p.char_count} chars</span>
                </div>
                {p.section_titles.length > 0 && (
                  <p className="text-xs font-semibold text-slate-700">
                    Sections: {p.section_titles.join(' · ')}
                  </p>
                )}
                <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3.5 font-sans text-xs leading-relaxed text-slate-700">
                  {(p.is_ocr && p.ocr_text) ? p.ocr_text : (p.text_content || '(No digital text detected on this page)')}
                </pre>
              </article>
            ))}
          </div>
        )
      )}

      {activeTab === 'images' && (
        images.length === 0 ? (
          <EmptyState title="No extracted images" description="No embedded figures or visual pages were extracted for this PDF." />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {images.map((img) => (
              <article key={img.id} className="card overflow-hidden flex flex-col">
                <div className="flex h-56 items-center justify-center bg-slate-100 overflow-hidden">
                  {img.image_url ? (
                    <img src={img.image_url} alt={img.original_caption || img.id} className="h-full w-full object-contain" />
                  ) : (
                    <ImageIcon className="h-8 w-8 text-slate-400" />
                  )}
                </div>
                <div className="p-4 space-y-2.5 text-xs flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Page {img.page_number} · {img.extraction_method} ({img.width}×{img.height})
                    </span>
                    {img.is_verified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Verified: {img.verified_disease_label}
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        {img.caption_status}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-700">
                    <strong>Original Caption:</strong> {img.original_caption || 'None detected'}
                  </p>
                  {img.ai_description && (
                    <p className="rounded-lg bg-amber-50/70 p-2.5 text-slate-700">
                      <strong>Unverified AI Description:</strong> {img.ai_description}
                    </p>
                  )}
                  <div className="flex gap-2 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      value={labelDrafts[img.id] ?? img.verified_disease_label ?? ''}
                      onChange={(e) => setLabelDrafts((prev) => ({ ...prev, [img.id]: e.target.value }))}
                      placeholder="Verified disease label (e.g., Late Blight)"
                      className="input-field py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingImageId === img.id}
                      onClick={() => void handleVerifyImage(img)}
                      className="btn-primary shrink-0 px-3 py-1.5 text-xs"
                    >
                      Verify
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {activeTab === 'tables' && (
        tables.length === 0 ? (
          <EmptyState title="No extracted tables" description="No structured tables were detected in this PDF." />
        ) : (
          <div className="space-y-5">
            {tables.map((tbl) => (
              <section key={tbl.id} className="card overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">{tbl.title}</h3>
                  <span className="text-xs text-slate-500">Page {tbl.page_number}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-xs text-left">
                    <thead className="bg-slate-50 font-semibold text-slate-700">
                      <tr>
                        {tbl.headers.map((h, i) => (
                          <th key={i} className="px-4 py-2.5">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {tbl.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-4 py-2 text-slate-700">{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        )
      )}

      {activeTab === 'chunks' && (
        chunks.length === 0 ? (
          <EmptyState title="No chunks generated" description="Process this document to inspect text, table, and image-caption chunks." />
        ) : (
          <div className="space-y-3">
            {chunks.map((c) => (
              <article key={c.chunk_id} className="card p-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px]">{c.chunk_id}</code>
                  <span className="rounded bg-brand-50 px-2 py-0.5 font-medium text-brand-800">{c.modality}</span>
                  <span className="text-slate-500">Page {c.page_number}</span>
                  {c.section_title && <span className="text-slate-500">· {c.section_title}</span>}
                  {c.is_ocr && <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800">OCR</span>}
                  {c.is_ethiopian_source && <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-800">Ethiopian</span>}
                </div>
                <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">{c.text}</p>
              </article>
            ))}
          </div>
        )
      )}

      {activeTab === 'embeddings' && (
        <section className="card p-6 space-y-4 text-sm text-slate-700">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Text Vectors (agricultural_text)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{chunks.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Image Vectors (agricultural_images)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{images.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Total Document Embeddings</p>
              <p className="mt-1 text-2xl font-bold text-brand-700">{doc.embedding_count}</p>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Text vectors (`BAAI/bge-m3` space) and image vectors (`CLIP/SigLIP` space) are indexed in
            separate collections and fused only via rank-based Reciprocal Rank Fusion (RRF) during hybrid queries.
          </p>
        </section>
      )}

      {activeTab === 'logs' && (
        logs.length === 0 ? (
          <EmptyState title="No processing logs yet" description="Logs are recorded automatically each time the ingestion pipeline runs." />
        ) : (
          <section className="card divide-y divide-slate-100">
            {logs.map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        entry.level === 'ERROR'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-brand-50 text-brand-800'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="font-mono font-semibold text-slate-800">{entry.stage}</span>
                  </div>
                  <p className="text-slate-700">{entry.message}</p>
                </div>
                <span className="text-[11px] text-slate-400">{formatDateTime(entry.created_at)}</span>
              </div>
            ))}
          </section>
        )
      )}
    </div>
  );
}
