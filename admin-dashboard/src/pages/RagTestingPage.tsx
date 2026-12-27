import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ragService } from '../api/service';
import { ragQueryService } from '../services/ragService';
import { CropBadge, DocTypeBadge } from '../components/Badges';
import { EmptyState } from '../components/StateViews';
import { CROP_CATEGORIES, formatDuration } from '../constants/domain';
import { useToast } from '../context/ToastContext';
import type {
  CropCategory,
  RagHealthResponse,
  RagQueryResponse,
  RagRetrievedImage,
} from '../types/rag';

const PRESET_QUESTIONS: { label: string; question: string; crop: CropCategory | 'all' }[] = [
  {
    label: 'EN · Turcicum Leaf Blight',
    question: 'What are the symptoms and management methods of Turcicum leaf blight in maize?',
    crop: 'maize',
  },
  {
    label: 'EN · Gray Leaf Spot',
    question: 'How is gray leaf spot managed in Ethiopia?',
    crop: 'maize',
  },
  {
    label: 'EN · Common Rust',
    question: 'What are the symptoms of common rust in maize?',
    crop: 'maize',
  },
  {
    label: 'አማ · TLB Symptoms',
    question: 'በበቆሎ ቅጠል ላይ የቱርሲከም ቅጠል በሽታ ምልክቶች',
    crop: 'maize',
  },
  {
    label: 'OM · TLB Symptoms',
    question: 'Mallattoo dhukkuba TLB boqqolloo maal?',
    crop: 'maize',
  },
  {
    label: 'Safety · Dosage Refusal',
    question: 'Spray 50 ml/ha fungicide for gray leaf spot?',
    crop: 'maize',
  },
];

export function RagTestingPage() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [question, setQuestion] = useState(PRESET_QUESTIONS[0].question);
  const [crop, setCrop] = useState<CropCategory | 'all'>(PRESET_QUESTIONS[0].crop);
  const [topK, setTopK] = useState(5);
  const [includeImages, setIncludeImages] = useState(true);

  const [sampleImage, setSampleImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [health, setHealth] = useState<RagHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [running, setRunning] = useState<'text' | 'image' | 'multimodal' | 't2i' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RagQueryResponse | null>(null);
  const [t2iResults, setT2iResults] = useState<{
    query: string;
    backend: string;
    is_fallback: boolean;
    results: RagRetrievedImage[];
  } | null>(null);

  useEffect(() => {
    if (ragService.isMockMode()) return;
    ragQueryService
      .getHealth()
      .then((h) => {
        setHealth(h);
        setHealthError(null);
      })
      .catch((err) => {
        setHealthError(err instanceof Error ? err.message : 'Backend unavailable');
      });
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleImageSelect = (file: File | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) {
      setSampleImage(null);
      setPreviewUrl(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Invalid image file',
        description: 'Please upload a JPEG, PNG, or WebP plant image.',
        variant: 'error',
      });
      return;
    }
    setSampleImage(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const runTextQuery = async () => {
    if (!question.trim()) {
      setError('Please enter an agricultural question before running text retrieval.');
      return;
    }
    setError(null);
    setT2iResults(null);
    setRunning('text');
    try {
      const response = await ragService.queryRag({
        question: question.trim(),
        crop,
        top_k: topK,
        include_images: includeImages,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Text RAG query failed.');
    } finally {
      setRunning(null);
    }
  };

  const runTextToImageQuery = async () => {
    if (!question.trim()) {
      setError('Please enter an English visual description to search images via SigLIP.');
      return;
    }
    setError(null);
    setResult(null);
    setRunning('t2i');
    try {
      if (ragService.isMockMode()) {
        toast({
          title: 'Live backend required',
          description: 'Disable Mock API mode in Settings to run real SigLIP text-to-image search.',
          variant: 'error',
        });
        return;
      }
      const response = await ragQueryService.searchTextToImage({
        question: question.trim(),
        crop,
        top_k: topK,
      });
      setT2iResults(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SigLIP text-to-image search failed.');
    } finally {
      setRunning(null);
    }
  };

  const runImageQuery = async () => {
    if (!sampleImage) {
      setError('Please upload a sample plant image to run image-based retrieval.');
      return;
    }
    setError(null);
    setT2iResults(null);
    setRunning('image');
    try {
      const response = await ragService.queryRagWithImage(sampleImage, {
        question: question.trim() || undefined,
        crop,
        top_k: topK,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image RAG query failed.');
    } finally {
      setRunning(null);
    }
  };

  const runMultimodalQuery = async () => {
    if (!question.trim() || !sampleImage) {
      setError('Enter both a question and a sample plant image for multimodal RRF retrieval.');
      return;
    }
    setError(null);
    setT2iResults(null);
    setRunning('multimodal');
    try {
      const response = ragService.isMockMode()
        ? await ragService.queryRag({ question: question.trim(), crop, top_k: topK, include_images: true })
        : await ragQueryService.queryMultimodal(question.trim(), sampleImage, { crop, top_k: topK });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multimodal RAG query failed.');
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live model status bar */}
      {!ragService.isMockMode() && (
        <section className="card flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
          {health ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Backend Live
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    health.embeddings.text_is_fallback
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-brand-50 text-brand-800'
                  }`}
                >
                  Text: {health.embeddings.text_backend} ({health.vector_store.text_vectors} vec)
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    health.embeddings.image_is_fallback
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-blue-50 text-blue-800'
                  }`}
                >
                  Image: {health.embeddings.image_backend} ({health.vector_store.image_vectors} vec)
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    health.retrieval.reranker_is_fallback
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Reranker: {health.retrieval.reranker_backend}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>Store: {health.vector_store.backend}</span>
                <span>· LLM: {health.llm_provider}</span>
                <span>· OCR: {health.ocr.provider}</span>
              </div>
            </>
          ) : healthError ? (
            <span className="inline-flex items-center gap-1.5 text-red-700">
              <AlertCircle className="h-4 w-4" />
              {healthError}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking live RAG models...
            </span>
          )}
        </section>
      )}

      {/* Query builder */}
      <section className="card p-6 space-y-5">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div>
              <label htmlFor="rag-question" className="label-text">
                Agricultural Question
              </label>
              <textarea
                id="rag-question"
                rows={3}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="input-field"
                placeholder="Ask a grounded agronomic question..."
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_QUESTIONS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setQuestion(preset.question);
                      setCrop(preset.crop);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
                    title={preset.question}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="rag-crop" className="label-text">
                  Crop Filter
                </label>
                <select
                  id="rag-crop"
                  value={crop}
                  onChange={(e) => setCrop(e.target.value as CropCategory | 'all')}
                  className="input-field"
                >
                  <option value="all">All Crops</option>
                  {CROP_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="rag-topk" className="label-text">
                  Top-K Chunks
                </label>
                <input
                  id="rag-topk"
                  type="number"
                  min={1}
                  max={10}
                  value={topK}
                  onChange={(e) => setTopK(Math.max(1, Math.min(10, Number(e.target.value) || 4)))}
                  className="input-field"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeImages}
                    onChange={(e) => setIncludeImages(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500"
                  />
                  Include matching figures
                </label>
              </div>
            </div>
          </div>

          {/* Sample image upload */}
          <div>
            <span className="label-text">Sample Plant Image (Optional)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleImageSelect(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />

            {previewUrl && sampleImage ? (
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <img
                  src={previewUrl}
                  alt="Uploaded sample plant"
                  className="h-40 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleImageSelect(null)}
                  className="absolute right-2 top-2 rounded-full bg-slate-900/70 p-1 text-white hover:bg-slate-900"
                  aria-label="Remove sample image"
                >
                  <X className="h-4 w-4" />
                </button>
                <p className="truncate px-3 py-2 text-xs font-medium text-slate-700">
                  {sampleImage.name}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-40 w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 text-center transition-colors hover:border-brand-500 hover:bg-brand-50/40"
              >
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="mt-2 text-xs font-medium text-slate-700">
                  Upload leaf/fruit photo
                </span>
                <span className="mt-0.5 text-[11px] text-slate-500">
                  CLIP / SigLIP visual retrieval
                </span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={running !== null}
            onClick={() => void runTextQuery()}
            className="btn-primary"
          >
            {running === 'text' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Run Text Retrieval
          </button>

          <button
            type="button"
            disabled={running !== null || !sampleImage}
            onClick={() => void runImageQuery()}
            className="btn-secondary"
          >
            {running === 'image' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImageIcon className="h-4 w-4" />
            )}
            Run Image Retrieval
          </button>

          <button
            type="button"
            disabled={running !== null || !question.trim()}
            onClick={() => void runTextToImageQuery()}
            className="btn-secondary border-blue-200 text-blue-800 hover:bg-blue-50"
          >
            {running === 't2i' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImageIcon className="h-4 w-4" />
            )}
            Text → Image (SigLIP)
          </button>

          <button
            type="button"
            disabled={running !== null || !sampleImage || !question.trim()}
            onClick={() => void runMultimodalQuery()}
            className="btn-secondary border-brand-300 text-brand-800 hover:bg-brand-50"
          >
            {running === 'multimodal' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Run Multimodal (Text + Image)
          </button>
        </div>
      </section>

      {/* Direct SigLIP Text-to-Image Results */}
      {t2iResults && (
        <section className="card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-blue-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                SigLIP Text → Image Results ({t2iResults.results.length})
              </h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                t2iResults.is_fallback
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-blue-50 text-blue-700'
              }`}
            >
              Backend: {t2iResults.backend}
            </span>
          </div>
          {t2iResults.results.length === 0 ? (
            <p className="text-xs text-slate-500">No matching reference images found.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {t2iResults.results.map((img) => (
                <figure
                  key={img.image_id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  {img.thumbnail_url ? (
                    <img
                      src={img.thumbnail_url}
                      alt={img.caption}
                      className="h-44 w-full object-cover bg-slate-50"
                    />
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-slate-100 text-slate-400">
                      <ImageIcon className="h-8 w-8" />
                    </div>
                  )}
                  <figcaption className="p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        {img.figure_number || `Page ${img.page_number}`} · p.{img.page_number}
                      </span>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 tabular-nums">
                        {img.score.toFixed(3)}
                      </span>
                    </div>
                    <p className="font-medium text-slate-900">{img.caption}</p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {img.disease && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          {img.disease}
                        </span>
                      )}
                      {img.retrieval_method && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {img.retrieval_method}
                        </span>
                      )}
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Results */}
      {!result && !t2iResults ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" />}
          title="Ready to test multimodal RAG"
          description="Run an English, Amharic, or Afan Oromo query, run direct SigLIP text-to-image search, or upload a plant photo above."
        />
      ) : result ? (
        <div className="space-y-6">
          {result.is_mock && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <strong>Mock Retrieval Result:</strong> Generated by the local mock API layer for UI
              testing. Disable Mock API mode in Settings to query the live FastAPI backend.
            </div>
          )}

          {/* Section 1: Generated Answer */}
          <section className="card border-brand-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-700 text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Generated Answer</h2>
                  <p className="text-[11px] text-slate-500">
                    Synthesized strictly from retrieved agricultural evidence
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-800">
                  Retrieval Score: {result.confidence.toFixed(2)}
                </span>
                {result.retrieval_strength && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-700">
                    Strength: {result.retrieval_strength}
                  </span>
                )}
                {result.support_status && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-700">
                    Support: {result.support_status.replace('_', ' ')}
                  </span>
                )}
                {result.evidence_coverage !== undefined && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 tabular-nums">
                    Coverage: {Math.round(result.evidence_coverage * 100)}%
                  </span>
                )}
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 tabular-nums">
                  {formatDuration(result.latency_ms)}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-600">
                  Mode: {result.mode}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-800 whitespace-pre-line">
              {result.generated_answer}
            </div>

            {(result.evidence_sufficient === false ||
              result.ethiopian_evidence_count !== undefined ||
              (result.citations && result.citations.length > 0)) && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs">
                {result.crop_compatible === false && result.mismatch_warning && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                    <strong>Crop Filter Mismatch:</strong> {result.mismatch_warning}
                  </p>
                )}
                {result.evidence_sufficient === false && result.crop_compatible !== false && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    <strong>Uncertainty Warning:</strong> Retrieved evidence did not meet the validation criteria for a reliable answer.
                  </p>
                )}
                {result.guardrail_warnings && result.guardrail_warnings.length > 0 && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                    <strong>Safety Guardrail:</strong> {result.guardrail_warnings.join(' ')}
                  </p>
                )}
                {result.ethiopian_evidence_count !== undefined && (
                  <p className="text-slate-600">
                    Evidence sources: <strong>{result.ethiopian_evidence_count}</strong> Ethiopian ·{' '}
                    <strong>{result.international_evidence_count ?? 0}</strong> International
                    {result.generation_mode && (
                      <span> · Mode: <code className="rounded bg-slate-100 px-1">{result.generation_mode}</code></span>
                    )}
                    {result.reranker_backend && (
                      <span> · Reranker: <code className="rounded bg-slate-100 px-1">{result.reranker_backend}</code></span>
                    )}
                    {result.dense_hits_count !== undefined && result.lexical_hits_count !== undefined && (
                      <span> · Hits: D={result.dense_hits_count} / BM25={result.lexical_hits_count}</span>
                    )}
                    {result.query_analysis?.language && (
                      <span> · Lang: <code className="rounded bg-slate-100 px-1">{result.query_analysis.language}</code></span>
                    )}
                  </p>
                )}
                {result.evidence_reasons && result.evidence_reasons.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
                    {result.evidence_reasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                )}
                {result.citations && result.citations.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {result.citations.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {result.disclaimer && (
              <p className="mt-4 rounded-lg bg-slate-50 px-3.5 py-2 text-xs text-slate-500">
                {result.disclaimer}
              </p>
            )}
          </section>

          {/* Section 2: Retrieved Evidence (Separated) */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <section className="card p-5 xl:col-span-2">
              <div className="mb-4 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Retrieved Document Chunks ({result.retrieved_chunks.length})
                </h2>
              </div>

              {result.retrieved_chunks.length === 0 ? (
                <p className="text-xs text-slate-500">No matching text chunks retrieved.</p>
              ) : (
                <div className="space-y-3">
                  {result.retrieved_chunks.map((chunk) => (
                    <article
                      key={chunk.chunk_id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <CropBadge crop={chunk.crop} />
                          <DocTypeBadge type={chunk.document_type} />
                          <span className="text-xs font-semibold text-slate-700">
                            Page {chunk.page_number}
                          </span>
                        </div>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                          Score: {chunk.score.toFixed(2)}
                        </span>
                      </div>

                      <p className="mt-2 text-xs font-semibold text-slate-900">
                        {chunk.document_title}
                        {chunk.section && (
                          <span className="font-normal text-slate-500"> · {chunk.section}</span>
                        )}
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                        {chunk.content}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <code className="font-mono">{chunk.chunk_id}</code>
                        {chunk.source_url && (
                          <a
                            href={chunk.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                          >
                            Source
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="card p-5">
              <div className="mb-4 flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Matching Research Images ({result.retrieved_images.length})
                </h2>
              </div>

              {result.retrieved_images.length === 0 ? (
                <p className="text-xs text-slate-500">No matching research figures returned.</p>
              ) : (
                <div className="space-y-4">
                  {result.retrieved_images.map((img) => (
                    <figure
                      key={img.image_id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      {img.thumbnail_url ? (
                        <img
                          src={img.thumbnail_url}
                          alt={img.caption}
                          className="h-40 w-full object-cover bg-slate-50"
                        />
                      ) : (
                        <div className="flex h-32 items-center justify-center bg-slate-100 text-slate-400">
                          <ImageIcon className="h-8 w-8" />
                        </div>
                      )}
                      <figcaption className="p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            {img.figure_number ? `${img.figure_number} · ` : ''}Page {img.page_number}
                          </span>
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 tabular-nums">
                            {img.score.toFixed(2)}
                          </span>
                        </div>
                        <p className="font-medium text-slate-900">{img.caption}</p>
                        {(img.disease || img.retrieval_method) && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {img.disease && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                {img.disease}
                              </span>
                            )}
                            {img.retrieval_method && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                {img.retrieval_method}
                              </span>
                            )}
                          </div>
                        )}
                        <p className="text-slate-500">{img.document_title}</p>
                        <p className="pt-1 font-mono text-[10px] text-slate-400 break-all">
                          {img.image_path}
                        </p>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
