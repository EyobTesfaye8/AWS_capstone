import axios from 'axios';
import { BookOpen, Bot, Send, Sparkles, User } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';

interface ChatTurn {
  role: 'specialist' | 'assistant';
  text: string;
  citations?: string[];
  images?: { caption?: string; thumbnail_url?: string }[];
}

const DEFAULT_RAG_URL =
  typeof window !== 'undefined' && window.location.protocol === 'https:'
    ? `${window.location.origin}/rag-api`
    : 'https://13-51-237-3.sslip.io';
const CROPS = ['all', 'tomato', 'maize', 'potato', 'pepper', 'apple', 'bean', 'coffee', 'wheat'];

const CROP_HINTS = ['coffee', 'wheat', 'bean', 'apple', 'tomato', 'potato', 'pepper', 'maize', 'corn'];

function detectCropFromQuestion(q: string): string | null {
  const lower = q.toLowerCase();
  for (const c of CROP_HINTS) {
    if (new RegExp(`\\b${c}\\b`).test(lower)) {
      return c === 'corn' ? 'maize' : c;
    }
  }
  return null;
}

// FarmPrint RAG maps any bare "rust" phrase to maize "common rust" internally,
// causing "Crop Filter Mismatch" or "Insufficient Evidence" for coffee/wheat/bean/apple rust.
// Disambiguate non-maize rust queries with their scientific names before calling RAG.
function normalizeQueryForRag(q: string, resolvedCrop: string | null): string {
  if (!resolvedCrop || resolvedCrop === 'maize') return q;
  if (resolvedCrop === 'coffee') {
    return q.replace(/\b(?:coffee\s+)?leaf\s+rust\b|\brust\b/gi, 'Hemileia vastatrix (CLR)');
  }
  if (resolvedCrop === 'wheat') {
    return q.replace(/\b(?:wheat\s+)?(?:stripe|yellow)\s+rust\b/gi, 'Puccinia striiformis (YR)');
  }
  if (resolvedCrop === 'bean') {
    return q.replace(/\b(?:common\s+)?bean\s+rust\b|\brust\b/gi, 'Uromyces appendiculatus');
  }
  if (resolvedCrop === 'apple') {
    return q.replace(/\bcedar[\s-]+apple\s+rust\b/gi, 'Gymnosporangium juniperi-virginianae');
  }
  return q;
}

function dedupeCitations(raw: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const str = (typeof entry === 'string' ? entry : JSON.stringify(entry)).trim();
    if (!str) continue;
    const shortTitle = str.replace(/\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$/i, '').trim() || str;
    const key = shortTitle.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(shortTitle);
  }
  return out;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <span key={i}>{part}</span>;
  });
}

function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="pt-1.5 text-sm font-bold text-slate-900">
              {renderInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="pt-2 text-[15px] font-bold text-slate-900">
              {renderInlineMarkdown(trimmed.slice(3))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>{renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(trimmed)}</p>;
      })}
    </div>
  );
}

export function SpecialistAssistantPage() {
  const [ragUrl, setRagUrl] = useState(
    (import.meta.env.VITE_RAG_API_URL as string | undefined)?.replace(/\/+$/, '') || DEFAULT_RAG_URL,
  );
  const [crop, setCrop] = useState('all');
  const [prioritizeEthiopian, setPrioritizeEthiopian] = useState(true);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: 'Hello! I am your Agricultural Specialist AI Research Assistant backed by FarmPrint RAG (Pinecone + Ethiopian Extension Guides). Ask about disease differentiation, resistance management, safe treatment timing, or compare symptoms before resolving an escalated case.',
    },
  ]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { role: 'specialist', text: q }]);
    setQuestion('');
    setLoading(true);
    setError(null);

    try {
      const effectiveCrop = crop !== 'all' ? crop : detectCropFromQuestion(q);
      const sanitizedQuestion = normalizeQueryForRag(q, effectiveCrop);
      const payload: Record<string, unknown> = {
        question: sanitizedQuestion,
        top_k: 5,
        include_images: true,
        prioritize_ethiopian: prioritizeEthiopian,
      };
      if (effectiveCrop) payload.crop = effectiveCrop;

      const { data } = await axios.post(`${ragUrl.replace(/\/+$/, '')}/api/v1/rag/query`, payload, {
        timeout: 45000,
      });

      const answer =
        (data.generated_answer as string | undefined) ||
        'No grounded answer returned for this query.';
      const rawCitations = Array.isArray(data.citations) ? data.citations : [];
      const citations = dedupeCitations(rawCitations);
      const images = Array.isArray(data.retrieved_images) ? data.retrieved_images.slice(0, 3) : [];

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: answer, citations, images },
      ]);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Could not reach FarmPrint RAG API.';
      setError(msg);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: 'Unable to retrieve evidence right now. Check that the RAG API URL is reachable.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-11rem)] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-slate-600">Crop:</span>
            <select
              value={crop}
              onChange={(e) => setCrop(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs capitalize"
            >
              {CROPS.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'All Crops' : c}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={prioritizeEthiopian}
              onChange={(e) => setPrioritizeEthiopian(e.target.checked)}
              className="rounded border-slate-300"
            />
            Prioritize Ethiopian Guides (EIAR / MoA)
          </label>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-500">RAG API:</span>
          <input
            value={ragUrl}
            onChange={(e) => setRagUrl(e.target.value)}
            className="w-60 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px]"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex gap-3 ${m.role === 'specialist' ? 'justify-end' : 'justify-start'}`}
          >
            {m.role === 'assistant' && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <Bot className="h-4 w-4" />
              </div>
            )}
            <div
              className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${
                m.role === 'specialist'
                  ? 'bg-emerald-700 text-white whitespace-pre-wrap'
                  : 'bg-slate-50 text-slate-800 border border-slate-200'
              }`}
            >
              {m.role === 'assistant' ? <SimpleMarkdown text={m.text} /> : m.text}
              {m.images && m.images.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {m.images.map((im, i) =>
                    im.thumbnail_url ? (
                      <img
                        key={i}
                        src={`${ragUrl.replace(/\/+$/, '')}${im.thumbnail_url}`}
                        alt={im.caption ?? 'Retrieved reference'}
                        className="h-20 w-full rounded-lg border border-slate-200 object-cover bg-white"
                      />
                    ) : null,
                  )}
                </div>
              )}
              {m.citations && m.citations.length > 0 && (
                <div className="mt-3 border-t border-slate-200 pt-2 text-[11px] text-slate-600 space-y-1">
                  <p className="inline-flex items-center gap-1 font-semibold text-slate-700">
                    <BookOpen className="h-3 w-3" /> Sources
                  </p>
                  {m.citations.map((cit, ci) => (
                    <p key={ci} className="truncate">
                      • {cit}
                    </p>
                  ))}
                </div>
              )}
            </div>
            {m.role === 'specialist' && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                <User className="h-4 w-4" />
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Sparkles className="h-4 w-4 animate-pulse text-emerald-600" />
            Retrieving Pinecone evidence & synthesizing answer...
          </div>
        )}
      </div>

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask e.g. How to differentiate Potato Early Blight vs Late Blight in humid weather?"
          className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-sm focus:border-emerald-600 focus:outline-none"
        />
        <button type="submit" disabled={loading || !question.trim()} className="btn-primary px-5">
          <Send className="h-4 w-4" />
          Ask
        </button>
      </form>
    </div>
  );
}
