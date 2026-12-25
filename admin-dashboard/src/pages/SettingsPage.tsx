import { RotateCcw, Save, Server } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { API_ENDPOINT_DOCS } from '../constants/domain';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import type { AppSettings } from '../types/rag';

export function SettingsPage() {
  const { settings, updateSettings, resetSettings } = useSettings();
  const { toast } = useToast();
  const [draft, setDraft] = useState<AppSettings>({ ...settings });

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (draft.chunk_overlap >= draft.chunk_size) {
      toast({
        title: 'Invalid chunk configuration',
        description: 'Chunk overlap must be smaller than chunk size.',
        variant: 'error',
      });
      return;
    }
    updateSettings(draft);
    toast({
      title: 'Settings saved',
      description: draft.use_mock_api
        ? 'Using Mock API mode for local testing.'
        : `Connected to FastAPI backend at ${draft.api_base_url}`,
      variant: 'success',
    });
  };

  const handleReset = () => {
    resetSettings();
    window.setTimeout(() => window.location.reload(), 150);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Backend API Connection</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Defaults come from <code className="rounded bg-slate-100 px-1">VITE_API_BASE_URL</code>{' '}
              and <code className="rounded bg-slate-100 px-1">VITE_USE_MOCK_API</code>.
            </p>
          </div>

          <div>
            <label htmlFor="settings-api-url" className="label-text">
              FastAPI Base URL
            </label>
            <input
              id="settings-api-url"
              type="url"
              value={draft.api_base_url}
              onChange={(e) => setDraft({ ...draft, api_base_url: e.target.value })}
              className="input-field font-mono text-xs"
              placeholder="http://localhost:8000"
              required
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <input
              type="checkbox"
              checked={draft.use_mock_api}
              onChange={(e) => setDraft({ ...draft, use_mock_api: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500"
            />
            <div className="text-xs">
              <p className="font-semibold text-slate-900">Use Mock API Service</p>
              <p className="mt-0.5 text-slate-600">
                Keep enabled while the FastAPI endpoints in <code className="font-mono">services/rag-service/</code>{' '}
                are being implemented. Disable to send real Axios requests directly to your backend.
              </p>
            </div>
          </label>

          <div>
            <label htmlFor="settings-max-mb" className="label-text">
              Client-Side Max PDF Size (MB)
            </label>
            <input
              id="settings-max-mb"
              type="number"
              min={1}
              max={200}
              value={draft.max_upload_size_mb}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  max_upload_size_mb: Math.max(1, Number(e.target.value) || 50),
                })
              }
              className="input-field w-40"
            />
          </div>
        </section>

        <section className="card p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Multimodal RAG Parameters</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Sent as processing options when triggering <code className="rounded bg-slate-100 px-1">/process</code>.
              Model names are configured on the FastAPI backend.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-chunk-size" className="label-text">
                Chunk Size (characters)
              </label>
              <input
                id="settings-chunk-size"
                type="number"
                min={200}
                max={4000}
                value={draft.chunk_size}
                onChange={(e) =>
                  setDraft({ ...draft, chunk_size: Math.max(200, Number(e.target.value) || 1000) })
                }
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="settings-chunk-overlap" className="label-text">
                Chunk Overlap (characters)
              </label>
              <input
                id="settings-chunk-overlap"
                type="number"
                min={0}
                max={1000}
                value={draft.chunk_overlap}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    chunk_overlap: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="input-field"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <div>
              <p className="text-slate-500">Text Embedding Model</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900">
                {draft.text_embedding_model}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Image Embedding Model</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900">
                {draft.image_embedding_model}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Vision-Language Caption Model</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900">
                {draft.vision_caption_model}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button type="submit" className="btn-primary">
              <Save className="h-4 w-4" />
              Save Settings
            </button>
            <button type="button" onClick={handleReset} className="btn-secondary">
              <RotateCcw className="h-4 w-4" />
              Reset Defaults
            </button>
          </div>
        </section>
      </form>

      {/* Endpoint contract documentation */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
          <Server className="h-4 w-4 text-brand-700" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Proposed FastAPI Backend Endpoint Contracts
            </h2>
            <p className="text-xs text-slate-500">
              All 10 endpoints are wired in <code className="rounded bg-slate-100 px-1">src/api/ragApi.ts</code>.
              Currently <code className="rounded bg-slate-100 px-1">services/rag-service/</code>{' '}
              contains empty placeholder files and needs these routes implemented.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Method</th>
                <th className="px-4 py-3">Endpoint</th>
                <th className="px-4 py-3">Purpose</th>
                <th className="px-5 py-3">Backend Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {API_ENDPOINT_DOCS.map((ep) => (
                <tr key={`${ep.method}-${ep.path}`} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 whitespace-nowrap">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                        ep.method === 'GET'
                          ? 'bg-blue-50 text-blue-700'
                          : ep.method === 'POST'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {ep.method}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-mono font-medium text-slate-900">
                    {ep.path}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{ep.purpose}</td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                      {ep.backendStatus}
                    </span>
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
