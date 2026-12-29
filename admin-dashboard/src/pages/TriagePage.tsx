import { CheckCircle2, Globe, RefreshCw, ShieldAlert } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchTriageQueue,
  getBackendUser,
  submitTriageReview,
  translateWithAws,
  type TriageCase,
} from '../api/backendApi';

const FILTER_LABELS: Record<'escalated' | 'resolved' | 'all', string> = {
  escalated: 'Needs Review',
  resolved: 'Answered',
  all: 'All Cases',
};

export function TriagePage() {
  const backendUser = getBackendUser();

  const [statusFilter, setStatusFilter] = useState<'escalated' | 'resolved' | 'all'>('escalated');
  const [cases, setCases] = useState<TriageCase[]>([]);
  const [selected, setSelected] = useState<TriageCase | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [decision, setDecision] = useState<'confirmed' | 'corrected'>('confirmed');
  const [verifiedDiagnosis, setVerifiedDiagnosis] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [amharicNotes, setAmharicNotes] = useState<string | null>(null);

  const loadQueue = async (filter = statusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTriageQueue(filter);
      setCases(res.data ?? []);
      if (selected) {
        const refreshed = (res.data ?? []).find((c) => c.id === selected.id) ?? null;
        setSelected(refreshed);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load cases.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQueue(statusFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleSelectCase = (c: TriageCase) => {
    setSelected(c);
    setDecision('confirmed');
    setVerifiedDiagnosis(c.expert_review?.verified_diagnosis ?? c.cv_label);
    setNotes(c.expert_review?.notes ?? '');
    setFeedback(null);
    setAmharicNotes(null);
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      await submitTriageReview(selected.id, {
        decision,
        verified_diagnosis: verifiedDiagnosis.trim(),
        notes: notes.trim(),
      });
      setFeedback('Review saved and farmer scan history updated.');
      await loadQueue(statusFilter);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTranslateFarmerNotes = async () => {
    if (!selected?.farmer_notes) return;
    try {
      const translated = await translateWithAws(selected.farmer_notes, 'am');
      setAmharicNotes(translated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Amazon Translate unavailable.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['escalated', 'resolved', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === st
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {FILTER_LABELS[st]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadQueue(statusFilter)}
          className="btn-secondary px-2.5 py-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white lg:col-span-5">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {FILTER_LABELS[statusFilter]} ({cases.length})
            </h3>
          </div>
          {cases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No cases found in &ldquo;{FILTER_LABELS[statusFilter]}&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {cases.map((c) => {
                const isSelected = selected?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectCase(c)}
                    className={`w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                      isSelected ? 'bg-brand-50' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{c.cv_label}</p>
                        <p className="text-xs text-slate-500 capitalize">
                          {c.detected_crop ?? c.farm_context.crop_type} · {c.farm_context.region}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          c.status === 'resolved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.status === 'resolved' ? 'Answered' : 'Needs Review'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Confidence: {Math.round(c.confidence * 100)}%</span>
                      <span>{new Date(c.created_at).toLocaleString()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          {!selected ? (
            <div className="flex h-80 flex-col items-center justify-center text-slate-400">
              <ShieldAlert className="mb-2 h-8 w-8" />
              <p className="text-sm">Select a case to review and reply to the farmer.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{selected.cv_label}</h3>
                  <p className="text-xs text-slate-500 capitalize">
                    Crop: {selected.detected_crop ?? selected.farm_context.crop_type} · Region:{' '}
                    {selected.farm_context.region} · Confidence:{' '}
                    {Math.round(selected.confidence * 100)}%
                  </p>
                </div>
                {selected.status === 'resolved' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Answered
                  </span>
                )}
              </div>

              {selected.image_url && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                  <img
                    src={selected.image_url}
                    alt={selected.cv_label}
                    className="max-h-72 w-full object-contain"
                  />
                </div>
              )}

              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">Farmer Notes:</span>
                  {selected.farmer_notes && (
                    <button
                      type="button"
                      onClick={() => void handleTranslateFarmerNotes()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline"
                    >
                      <Globe className="h-3 w-3" />
                      Translate to Amharic (AWS)
                    </button>
                  )}
                </div>
                <p>{selected.farmer_notes || 'No notes provided.'}</p>
                {amharicNotes && (
                  <p className="mt-1 rounded bg-white p-2 text-slate-800 border border-slate-200">
                    {amharicNotes}
                  </p>
                )}
              </div>

              <form onSubmit={handleSubmitReview} className="space-y-3 border-t border-slate-200 pt-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Decision</label>
                    <select
                      value={decision}
                      onChange={(e) => setDecision(e.target.value as 'confirmed' | 'corrected')}
                      disabled={selected.status === 'resolved' || backendUser?.role !== 'agronomist'}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="confirmed">Confirm AI Diagnosis</option>
                      <option value="corrected">Correct Diagnosis</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Verified Diagnosis
                    </label>
                    <input
                      value={verifiedDiagnosis}
                      onChange={(e) => setVerifiedDiagnosis(e.target.value)}
                      disabled={selected.status === 'resolved' || backendUser?.role !== 'agronomist'}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Verified Recommendation & Notes (visible in farmer scan history)
                  </label>
                  <textarea
                    rows={4}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={selected.status === 'resolved' || backendUser?.role !== 'agronomist'}
                    placeholder="Provide verified treatment steps, timing, and preventive measures..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    required
                    minLength={5}
                  />
                </div>
                {feedback && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    {feedback}
                  </p>
                )}
                {selected.status !== 'resolved' && backendUser?.role === 'agronomist' && (
                  <button type="submit" disabled={submitting} className="btn-primary">
                    {submitting ? 'Submitting...' : 'Submit Verified Review & Resolve'}
                  </button>
                )}
                {backendUser?.role !== 'agronomist' && selected.status !== 'resolved' && (
                  <p className="text-xs text-amber-700">
                    Read-only view for admin. Sign in with an <strong>agronomist</strong> account to submit reviews.
                  </p>
                )}
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
