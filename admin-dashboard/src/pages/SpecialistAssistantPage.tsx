import axios from 'axios';
import { BookOpen, Bot, Send, Sparkles, User } from 'lucide-react';
import { useState, type FormEvent } from 'react';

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
      text: 'Hello! I am your Agricultural Specialist AI Research Assistant backed by FarmPrint RAG (Gemini + Pinecone + Ethiopian Extension Guides). Ask about disease differentiation, resistance management, safe treatment timing, or compare symptoms before resolving an escalated case.',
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
      const payload: Record<string, unknown> = {
        question: q,
        top_k: 4,
        include_images: true,
        prioritize_ethiopian: prioritizeEthiopian,
      };
      if (crop !== 'all') payload.crop = crop;

      const { data } = await axios.post(`${ragUrl.replace(/\/+$/, '')}/api/v1/rag/query`, payload, {
        timeout: 45000,
      });

      const answer =
        (data.generated_answer as string | undefined) ||
        'No grounded answer returned for this query.';
      const rawCitations = Array.isArray(data.citations) ? data.citations : [];
      const citations = rawCitations.map((c: unknown) =>
        typeof c === 'string' ? c : JSON.stringify(c),
      );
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
              className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${
                m.role === 'specialist'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-50 text-slate-800 border border-slate-200'
              }`}
            >
              {m.text}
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
