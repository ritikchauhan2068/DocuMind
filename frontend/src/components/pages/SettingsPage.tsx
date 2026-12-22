import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Save, ShieldAlert } from 'lucide-react';
import type { PlatformSettings } from '../../types/documents';

interface SettingsPageProps {
  settings: PlatformSettings | null;
  onSave: (patch: Partial<PlatformSettings>) => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ settings, onSave }) => {
  const [form, setForm] = useState<Partial<PlatformSettings>>({});
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setForm({
        llm_model: settings.llm_model,
        embedding_provider: settings.embedding_provider,
        embedding_model: settings.embedding_model,
        embedding_dimension: settings.embedding_dimension,
        top_k: settings.top_k,
        dense_top_k: settings.dense_top_k,
        keyword_top_k: settings.keyword_top_k,
        rerank_top_k: settings.rerank_top_k,
        max_rewrites: settings.max_rewrites,
        max_revisions: settings.max_revisions,
        max_corrective_retrievals: settings.max_corrective_retrievals,
        similarity_threshold: settings.similarity_threshold,
        chunk_size: settings.chunk_size,
        chunk_overlap: settings.chunk_overlap,
        enable_hallucination_check: settings.enable_hallucination_check,
        enable_answer_relevance_check: settings.enable_answer_relevance_check,
        temperature: settings.temperature,
      });
    }
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await onSave(form);
      setSavedMsg('Configuration saved to backend.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return (
      <div className="p-8 text-xs font-mono text-text-muted">Loading configuration...</div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 max-w-3xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text">Settings</h1>
        <p className="text-xs text-text-muted mt-0.5">
          Configure Gemini model selection, retrieval parameters, and Self-RAG verification budgets. API keys are never exposed to the browser.
        </p>
      </div>

      {/* API Key Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div
          className={`rounded-xl border p-4 flex items-start gap-3 text-xs ${
            settings.api_key_configured
              ? 'border-success/35 bg-success/10 text-success'
              : 'border-warning/35 bg-warning/10 text-warning'
          }`}
        >
          {settings.api_key_configured ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="font-semibold flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Gemini API Key: {settings.api_key_configured ? 'Configured' : 'Not Detected'}
            </div>
            <p className="mt-1 opacity-90">
              Set <code className="font-mono">GOOGLE_API_KEY</code> or{' '}
              <code className="font-mono">GEMINI_API_KEY</code> in <code className="font-mono">backend/.env</code>.
            </p>
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 flex items-start gap-3 text-xs ${
            settings.nvidia_api_key_configured
              ? 'border-success/35 bg-success/10 text-success'
              : 'border-border bg-surface text-text-muted'
          }`}
        >
          {settings.nvidia_api_key_configured ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="font-semibold flex items-center gap-1.5">
              NVIDIA NIM API Key: {settings.nvidia_api_key_configured ? 'Configured' : 'Optional'}
            </div>
            <p className="mt-1 opacity-90">
              Set <code className="font-mono">NVIDIA_API_KEY</code> to use NVIDIA embeddings API.
            </p>
          </div>
        </div>
      </div>

      {/* Read-only Infrastructure Info */}
      <div className="rounded-xl border border-border bg-surface p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <div className="text-[10px] font-mono uppercase text-text-muted">LLM Provider</div>
          <div className="text-text font-medium mt-1">{settings.llm_provider}</div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-text-muted">Embedding Engine</div>
          <div className="font-mono text-text mt-1">
            {settings.embedding_model} ({settings.embedding_dimension}d)
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-text-muted">Vector Database</div>
          <div className="text-text font-medium mt-1">{settings.vector_db}</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="text-text-muted font-medium">Embedding Provider (API-based, 512MB safe)</span>
            <select
              value={form.embedding_provider || settings.embedding_provider || 'gemini'}
              onChange={(e) => {
                const prov = e.target.value;
                const meta = settings.available_embedding_providers?.[prov];
                setForm((f) => ({
                  ...f,
                  embedding_provider: prov,
                  embedding_model: meta?.default_model || f.embedding_model,
                  embedding_dimension: meta?.default_dimension || f.embedding_dimension,
                }));
              }}
              className="w-full rounded-md border border-border bg-bg px-3 py-2 text-text focus:outline-none focus:border-accent/60"
            >
              <option value="gemini">Google Gemini Embeddings API</option>
              <option value="nvidia">NVIDIA NIM Embeddings API</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-text-muted font-medium">Embedding Model</span>
            <select
              value={`${form.embedding_model || settings.embedding_model}|${form.embedding_dimension || settings.embedding_dimension}`}
              onChange={(e) => {
                const [model, dim] = e.target.value.split('|');
                setForm((f) => ({
                  ...f,
                  embedding_model: model,
                  embedding_dimension: Number(dim),
                }));
              }}
              className="w-full rounded-md border border-border bg-bg px-3 py-2 font-mono text-text focus:outline-none focus:border-accent/60"
            >
              {(
                settings.available_embedding_providers?.[
                  form.embedding_provider || settings.embedding_provider || 'gemini'
                ]?.models || [
                  {
                    id: settings.embedding_model,
                    dimension: settings.embedding_dimension,
                    label: `${settings.embedding_model} (${settings.embedding_dimension}-dim)`,
                  },
                ]
              ).map((m) => (
                <option key={`${m.id}|${m.dimension}`} value={`${m.id}|${m.dimension}`}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-text-muted font-medium">Active Gemini Model</span>
            <select
              value={form.llm_model || ''}
              onChange={(e) => setForm((f) => ({ ...f, llm_model: e.target.value }))}
              className="w-full rounded-md border border-border bg-bg px-3 py-2 font-mono text-text focus:outline-none focus:border-accent/60"
            >
              {settings.available_models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <NumberField
            label="Temperature (0 - 1)"
            value={form.temperature ?? 0}
            step={0.1}
            min={0}
            max={1}
            onChange={(v) => setForm((f) => ({ ...f, temperature: v }))}
          />
          <NumberField
            label="Hybrid Top-K"
            value={form.top_k ?? 6}
            min={1}
            max={20}
            onChange={(v) => setForm((f) => ({ ...f, top_k: v }))}
          />
          <NumberField
            label="Rerank Top-K"
            value={form.rerank_top_k ?? 4}
            min={1}
            max={20}
            onChange={(v) => setForm((f) => ({ ...f, rerank_top_k: v }))}
          />
          <NumberField
            label="Max Query Rewrites"
            value={form.max_rewrites ?? 2}
            min={0}
            max={5}
            onChange={(v) => setForm((f) => ({ ...f, max_rewrites: v }))}
          />
          <NumberField
            label="Max Answer Revisions"
            value={form.max_revisions ?? 2}
            min={0}
            max={5}
            onChange={(v) => setForm((f) => ({ ...f, max_revisions: v }))}
          />
          <NumberField
            label="Similarity Threshold"
            value={form.similarity_threshold ?? 0.25}
            step={0.05}
            min={0}
            max={1}
            onChange={(v) => setForm((f) => ({ ...f, similarity_threshold: v }))}
          />
          <NumberField
            label="Chunk Size (chars)"
            value={form.chunk_size ?? 1000}
            step={100}
            min={200}
            max={4000}
            onChange={(v) => setForm((f) => ({ ...f, chunk_size: v }))}
          />
        </div>

        <div className="pt-2 space-y-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.enable_hallucination_check)}
              onChange={(e) =>
                setForm((f) => ({ ...f, enable_hallucination_check: e.target.checked }))
              }
              className="accent-[#5EEAD4]"
            />
            <span className="text-text">Enable Hallucination & Grounding Grader</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.enable_answer_relevance_check)}
              onChange={(e) =>
                setForm((f) => ({ ...f, enable_answer_relevance_check: e.target.checked }))
              }
              className="accent-[#5EEAD4]"
            />
            <span className="text-text">Enable Answer Relevance Grader</span>
          </label>
        </div>

        {error && <div className="text-xs text-error">{error}</div>}
        {savedMsg && <div className="text-xs text-success">{savedMsg}</div>}

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-accent text-[#0B0D10] text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Configuration
          </button>
        </div>
      </form>
    </div>
  );
};

const NumberField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, onChange }) => (
  <label className="space-y-1.5">
    <span className="text-text-muted font-medium">{label}</span>
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full rounded-md border border-border bg-bg px-3 py-2 font-mono text-text focus:outline-none focus:border-accent/60"
    />
  </label>
);
