import { ArrowRight, FileUp, Folder, Layers, Sprout } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ragService } from '../api/service';
import { ErrorState, LoadingState } from '../components/StateViews';
import { CROP_CATEGORIES, DOCUMENT_TYPES, formatBytes } from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useAsyncData } from '../hooks/useAsyncData';

export function CropCategoriesPage() {
  const { settings } = useSettings();
  const { data: documents, loading, error, refetch } = useAsyncData(
    () => ragService.listDocuments(),
    [settings.use_mock_api, settings.api_base_url],
  );

  if (loading) return <LoadingState message="Loading crop category organization..." />;
  if (error || !documents) {
    return (
      <ErrorState
        message={error ?? 'Could not load documents.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Automated Backend Directory Structure
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Uploaded PDFs are classified into 5 primary crop folders and type subfolders managed by
            FastAPI (`knowledge_base/&lt;crop&gt;/&lt;type&gt;/`).
          </p>
        </div>
        <Link to="/upload" className="btn-primary shrink-0 text-xs">
          <FileUp className="h-3.5 w-3.5" />
          Upload Classified PDF
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {CROP_CATEGORIES.map((crop) => {
          const items = documents.filter((d) => d.crop === crop.value);
          const indexed = items.filter((d) => d.status === 'INDEXED').length;
          const totalChunks = items.reduce((s, d) => s + d.chunk_count, 0);
          const totalImages = items.reduce((s, d) => s + d.image_count, 0);
          const totalBytes = items.reduce((s, d) => s + d.file_size_bytes, 0);
          const indexedPct = items.length ? Math.round((indexed / items.length) * 100) : 0;

          return (
            <article key={crop.value} className="card flex flex-col p-5 transition-shadow hover:shadow-card-hover">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-xl ${crop.badgeBg} ${crop.badgeText}`}
                  >
                    <Sprout className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{crop.label}</h3>
                    <p className="text-xs italic text-slate-500">{crop.scientificName}</p>
                  </div>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {items.length} PDF{items.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs">
                <div>
                  <p className="text-slate-500">Chunks</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{totalChunks}</p>
                </div>
                <div>
                  <p className="text-slate-500">Images</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{totalImages}</p>
                </div>
                <div>
                  <p className="text-slate-500">Size</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{formatBytes(totalBytes)}</p>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-500">Indexing progress</span>
                  <span className="font-medium text-slate-800">
                    {indexed}/{items.length} indexed ({indexedPct}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${indexedPct}%`, backgroundColor: crop.color }}
                  />
                </div>
              </div>

              <div className="mt-4 flex-1">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Layers className="h-3.5 w-3.5" />
                  Subfolders (`knowledge_base/{crop.folderName}/`)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DOCUMENT_TYPES.map((type) => {
                    const count = items.filter((d) => d.document_type === type.value).length;
                    return (
                      <span
                        key={type.value}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                          count > 0
                            ? 'border-brand-200 bg-brand-50 font-medium text-brand-800'
                            : 'border-slate-200 bg-white text-slate-400'
                        }`}
                      >
                        <Folder className="h-3 w-3" />
                        {type.folderName}/
                        {count > 0 && <span className="ml-0.5 font-bold">{count}</span>}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 flex gap-2 border-t border-slate-100 pt-4">
                <Link
                  to={`/documents?crop=${crop.value}`}
                  className="btn-secondary flex-1 text-xs"
                >
                  Browse Files
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link to={`/upload?crop=${crop.value}`} className="btn-primary flex-1 text-xs">
                  Upload
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
