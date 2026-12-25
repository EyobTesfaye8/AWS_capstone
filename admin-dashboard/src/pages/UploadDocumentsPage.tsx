import {
  AlertCircle,
  CheckCircle2,
  FileText,
  FolderTree,
  Loader2,
  Plus,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ragService } from '../api/service';
import {
  CROP_CATEGORIES,
  DOCUMENT_TYPES,
  buildExpectedStoragePath,
  formatBytes,
} from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import type { CropCategory, DocumentType } from '../types/rag';

interface QueuedPdf {
  id: string;
  file: File;
  progress: number;
  status: 'queued' | 'uploading' | 'uploaded' | 'error';
  error?: string;
  uploadedDocId?: string;
}

const VALID_CROPS = new Set<string>(CROP_CATEGORIES.map((c) => c.value));

export function UploadDocumentsPage() {
  const [searchParams] = useSearchParams();
  const initialCropParam = searchParams.get('crop') ?? 'tomato';
  const initialCrop: CropCategory = VALID_CROPS.has(initialCropParam)
    ? (initialCropParam as CropCategory)
    : 'tomato';

  const { settings } = useSettings();
  const { toast } = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<QueuedPdf[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [autoProcess, setAutoProcess] = useState(true);

  const [crop, setCrop] = useState<CropCategory>(initialCrop);
  const [documentType, setDocumentType] = useState<DocumentType>('disease_management');
  const [disease, setDisease] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [publicationYear, setPublicationYear] = useState(String(new Date().getFullYear()));
  const [sourceOrganization, setSourceOrganization] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [license, setLicense] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const maxBytes = settings.max_upload_size_mb * 1024 * 1024;

  const addFiles = (incoming: FileList | File[]) => {
    setFileError(null);
    const rejected: string[] = [];
    const accepted: QueuedPdf[] = [];

    for (const file of Array.from(incoming)) {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        rejected.push(`"${file.name}" is not a PDF file.`);
        continue;
      }
      if (file.size === 0) {
        rejected.push(`"${file.name}" is empty (0 bytes).`);
        continue;
      }
      if (file.size > maxBytes) {
        rejected.push(
          `"${file.name}" (${formatBytes(file.size)}) exceeds the ${settings.max_upload_size_mb} MB limit.`,
        );
        continue;
      }
      accepted.push({
        id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        progress: 0,
        status: 'queued',
      });
    }

    if (rejected.length > 0) {
      setFileError(rejected.join(' '));
    }
    if (accepted.length > 0) {
      setQueue((prev) => [...prev, ...accepted]);
      if (!title.trim() && accepted.length === 1 && queue.length === 0) {
        setTitle(accepted[0].file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim());
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const removeQueued = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const addKeyword = () => {
    const cleaned = keywordInput.trim();
    if (!cleaned) return;
    if (!keywords.includes(cleaned)) {
      setKeywords((prev) => [...prev, cleaned]);
    }
    setKeywordInput('');
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (queue.filter((q) => q.status === 'queued' || q.status === 'error').length === 0) {
      errors.files = 'Please select at least one valid PDF document.';
    }
    if (queue.length === 1 && title.trim().length < 2) {
      errors.title = 'Document title must be at least 2 characters.';
    }
    const yearNum = Number(publicationYear);
    if (!Number.isInteger(yearNum) || yearNum < 1950 || yearNum > new Date().getFullYear() + 1) {
      errors.publicationYear = `Enter a valid year between 1950 and ${new Date().getFullYear() + 1}.`;
    }
    if (sourceUrl.trim()) {
      try {
        const parsed = new URL(sourceUrl.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          errors.sourceUrl = 'URL must start with http:// or https://.';
        }
      } catch {
        errors.sourceUrl = 'Enter a valid publication URL (including https://).';
      }
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const pendingItems = queue.filter((q) => q.status === 'queued' || q.status === 'error');
    setIsUploading(true);
    let successCount = 0;

    for (let i = 0; i < pendingItems.length; i += 1) {
      const item = pendingItems[i];
      const derivedTitle =
        pendingItems.length === 1 && title.trim()
          ? title.trim()
          : title.trim()
            ? `${title.trim()} — ${item.file.name.replace(/\.pdf$/i, '')}`
            : item.file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();

      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 0, error: undefined } : q)),
      );

      try {
        const uploaded = await ragService.uploadDocument(
          {
            file: item.file,
            title: derivedTitle,
            crop,
            document_type: documentType,
            disease: disease.trim() || undefined,
            author: author.trim(),
            publication_year: Number(publicationYear),
            source_organization: sourceOrganization.trim(),
            source_url: sourceUrl.trim() || undefined,
            license: license.trim() || undefined,
            keywords,
            description: description.trim(),
            auto_process: false,
          },
          (percent) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, progress: percent } : q)),
            );
          },
        );

        if (autoProcess) {
          await ragService.processDocument(uploaded.id, {
            chunk_size: settings.chunk_size,
            chunk_overlap: settings.chunk_overlap,
          });
        }

        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'uploaded', progress: 100, uploadedDocId: uploaded.id }
              : q,
          ),
        );
        successCount += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: message } : q)),
        );
        toast({
          title: `Upload failed: ${item.file.name}`,
          description: message,
          variant: 'error',
        });
      }
    }

    setIsUploading(false);

    if (successCount > 0) {
      toast({
        title: `${successCount} document${successCount > 1 ? 's' : ''} uploaded`,
        description: autoProcess
          ? 'Ingestion pipeline started automatically.'
          : 'Saved in repository. Trigger processing anytime from the Library or Pipeline.',
        variant: 'success',
      });
    }
  };

  const previewFilename = queue[0]?.file.name || 'document.pdf';
  const expectedPath = buildExpectedStoragePath(crop, documentType, previewFilename);

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      {/* Left 2 cols: Dropzone + metadata form */}
      <div className="space-y-6 xl:col-span-2">
        <section className="card p-6">
          <h2 className="text-sm font-semibold text-slate-900">1. Select PDF Documents</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Upload one or multiple agricultural research PDFs (max {settings.max_upload_size_mb} MB
            each).
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
              dragActive
                ? 'border-brand-600 bg-brand-50'
                : 'border-slate-300 bg-slate-50/70 hover:border-brand-500 hover:bg-brand-50/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-medium text-slate-800">
              Drag & drop PDF files here, or <span className="text-brand-700 underline">browse</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Only `.pdf` files are accepted · Client-side size limit: {settings.max_upload_size_mb} MB
            </p>
          </div>

          {(fileError || formErrors.files) && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fileError || formErrors.files}</span>
            </div>
          )}

          {queue.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {queue.map((item) => (
                <li key={item.id} className="p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {item.file.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatBytes(item.file.size)} ·{' '}
                          {item.status === 'queued' && 'Ready to upload'}
                          {item.status === 'uploading' && `Uploading ${item.progress}%`}
                          {item.status === 'uploaded' && 'Uploaded'}
                          {item.status === 'error' && 'Failed'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.status === 'uploading' && (
                        <Loader2 className="h-4 w-4 animate-spin text-brand-700" />
                      )}
                      {item.status === 'uploaded' && (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      )}
                      {item.status !== 'uploading' && (
                        <button
                          type="button"
                          onClick={() => removeQueued(item.id)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  {(item.status === 'uploading' || item.status === 'uploaded') && (
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          item.status === 'uploaded' ? 'bg-emerald-500' : 'bg-brand-600'
                        }`}
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  )}
                  {item.error && (
                    <p className="mt-1.5 text-xs text-red-600">{item.error}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">2. Classification & Metadata</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Metadata is stored in PostgreSQL and attached to every text chunk and image vector in
              ChromaDB.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="upload-crop" className="label-text">
                Crop Category *
              </label>
              <select
                id="upload-crop"
                value={crop}
                onChange={(e) => setCrop(e.target.value as CropCategory)}
                className="input-field"
              >
                {CROP_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label} ({c.scientificName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="upload-type" className="label-text">
                Document Type *
              </label>
              <select
                id="upload-type"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as DocumentType)}
                className="input-field"
              >
                {DOCUMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="upload-title" className="label-text">
              Document Title {queue.length <= 1 ? '*' : '(optional prefix for batch)'}
            </label>
            <input
              id="upload-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-field"
              placeholder="e.g., Tomato Late Blight Integrated Management Guide"
            />
            {formErrors.title && <p className="mt-1 text-xs text-red-600">{formErrors.title}</p>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="upload-author" className="label-text">
                Author
              </label>
              <input
                id="upload-author"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="input-field"
                placeholder="e.g., FAO Plant Production Division"
              />
            </div>

            <div>
              <label htmlFor="upload-year" className="label-text">
                Publication Year *
              </label>
              <input
                id="upload-year"
                type="number"
                value={publicationYear}
                onChange={(e) => setPublicationYear(e.target.value)}
                className="input-field"
                min={1950}
                max={new Date().getFullYear() + 1}
              />
              {formErrors.publicationYear && (
                <p className="mt-1 text-xs text-red-600">{formErrors.publicationYear}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="upload-org" className="label-text">
                Source Organization
              </label>
              <input
                id="upload-org"
                type="text"
                value={sourceOrganization}
                onChange={(e) => setSourceOrganization(e.target.value)}
                className="input-field"
                placeholder="e.g., International Potato Center (CIP)"
              />
            </div>

            <div>
              <label htmlFor="upload-url" className="label-text">
                Original Publication URL
              </label>
              <input
                id="upload-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                className="input-field"
                placeholder="https://..."
              />
              {formErrors.sourceUrl && (
                <p className="mt-1 text-xs text-red-600">{formErrors.sourceUrl}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="upload-disease" className="label-text">
                Disease or Pest (optional)
              </label>
              <input
                id="upload-disease"
                type="text"
                value={disease}
                onChange={(e) => setDisease(e.target.value)}
                className="input-field"
                placeholder="e.g., Late Blight, Fall Armyworm"
              />
            </div>

            <div>
              <label htmlFor="upload-license" className="label-text">
                License (optional)
              </label>
              <input
                id="upload-license"
                type="text"
                value={license}
                onChange={(e) => setLicense(e.target.value)}
                className="input-field"
                placeholder="e.g., CC BY 4.0, Public Domain"
              />
            </div>
          </div>

          <div>
            <label htmlFor="upload-keywords" className="label-text">
              Keywords
            </label>
            <div className="flex gap-2">
              <input
                id="upload-keywords"
                type="text"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addKeyword();
                  }
                }}
                className="input-field"
                placeholder="Type a keyword and press Enter (e.g., late blight)"
              />
              <button type="button" onClick={addKeyword} className="btn-secondary shrink-0">
                <Plus className="h-4 w-4" />
                Add
              </button>
            </div>
            {keywords.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {keywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800"
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={() => setKeywords((prev) => prev.filter((k) => k !== kw))}
                      className="rounded-full hover:text-brand-950"
                      aria-label={`Remove keyword ${kw}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="upload-desc" className="label-text">
              Description
            </label>
            <textarea
              id="upload-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input-field"
              placeholder="Brief summary of diseases, pests, treatments, or agronomic practices covered in this document."
            />
          </div>
        </section>
      </div>

      {/* Right col: Organization preview & actions */}
      <div className="space-y-6">
        <section className="card p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <FolderTree className="h-5 w-5 text-brand-700" />
            <h3 className="text-sm font-semibold">Backend Storage Organization</h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            FastAPI automatically organizes uploaded PDFs and extracted images on server storage by
            crop and document type. The frontend never creates server folders directly.
          </p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 break-all">
            {expectedPath}
          </div>
          <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Chunk Size</span>
              <span className="font-semibold text-slate-900">{settings.chunk_size} chars</span>
            </div>
            <div className="flex justify-between">
              <span>Chunk Overlap</span>
              <span className="font-semibold text-slate-900">{settings.chunk_overlap} chars</span>
            </div>
            <div className="flex justify-between">
              <span>Text Embeddings</span>
              <span className="font-semibold text-slate-900">{settings.text_embedding_model}</span>
            </div>
            <div className="flex justify-between">
              <span>Image Embeddings</span>
              <span className="truncate max-w-[160px] font-semibold text-slate-900">
                {settings.image_embedding_model}
              </span>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <input
              type="checkbox"
              checked={autoProcess}
              onChange={(e) => setAutoProcess(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500"
            />
            <span className="text-xs text-slate-700">
              <strong className="block text-slate-900">Trigger pipeline immediately</strong>
              Runs PDF extraction, chunking, VLM captioning, and ChromaDB indexing after upload.
            </span>
          </label>

          <button type="submit" disabled={isUploading} className="btn-primary w-full py-2.5">
            {isUploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <UploadCloud className="h-4 w-4" />
                Upload {queue.filter((q) => q.status === 'queued' || q.status === 'error').length || ''} Document
                {queue.filter((q) => q.status === 'queued' || q.status === 'error').length === 1
                  ? ''
                  : 's'}
              </>
            )}
          </button>

          {queue.some((q) => q.status === 'uploaded') && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/pipeline')}
                className="btn-secondary flex-1 text-xs"
              >
                Monitor Pipeline
              </button>
              <button
                type="button"
                onClick={() => navigate('/documents')}
                className="btn-secondary flex-1 text-xs"
              >
                Open Library
              </button>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}
