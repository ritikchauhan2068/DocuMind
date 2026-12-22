import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, Play, Plus, Trash2 } from 'lucide-react';
import type { DocumentRecord, EvalDataset, EvalRun } from '../../types/documents';
import { formatDateTime, formatDuration } from '../../utils/format';

interface EvaluationDashboardProps {
  documents: DocumentRecord[];
  datasets: EvalDataset[];
  runs: EvalRun[];
  onCreateDataset: (payload: {
    name: string;
    description: string;
    document_ids: string[];
    items: Array<{ question: string; expected_answer: string; relevant_pages: number[] }>;
  }) => Promise<void>;
  onDeleteDataset: (id: string) => Promise<void>;
  onRunEvaluation: (datasetId: string) => Promise<EvalRun>;
}

export const EvaluationDashboard: React.FC<EvaluationDashboardProps> = ({
  documents,
  datasets,
  runs,
  onCreateDataset,
  onDeleteDataset,
  onRunEvaluation,
}) => {
  const [name, setName] = useState('');
  const [questionsText, setQuestionsText] = useState('');
  const [selectedDocId, setSelectedDocId] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);

  const latestRun = runs[0] || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = questionsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!name.trim() || lines.length === 0) return;
    setError(null);
    try {
      await onCreateDataset({
        name: name.trim(),
        description: '',
        document_ids: selectedDocId ? [selectedDocId] : [],
        items: lines.map((q) => ({ question: q, expected_answer: '', relevant_pages: [] })),
      });
      setName('');
      setQuestionsText('');
      setShowNewForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create dataset.');
    }
  };

  const handleRun = async (id: string) => {
    setRunningId(id);
    setError(null);
    try {
      await onRunEvaluation(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed.');
    } finally {
      setRunningId(null);
    }
  };

  const chartData = latestRun
    ? [
        { metric: 'Precision', score: Number(((latestRun.summary.context_precision ?? 0) * 100).toFixed(1)) },
        { metric: 'Recall', score: Number(((latestRun.summary.context_recall ?? 0) * 100).toFixed(1)) },
        { metric: 'Faithfulness', score: Number(((latestRun.summary.faithfulness ?? 0) * 100).toFixed(1)) },
        { metric: 'Relevancy', score: Number(((latestRun.summary.answer_relevancy ?? 0) * 100).toFixed(1)) },
      ]
    : [];

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-text">Evaluation</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Measure real Self-RAG context precision, faithfulness, answer relevancy, latency, and token usage.
          </p>
        </div>
        <button
          onClick={() => setShowNewForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-[#0B0D10] text-xs font-semibold hover:opacity-90"
        >
          <Plus className="w-3.5 h-3.5" /> New Dataset
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-error/40 bg-error/10 p-3 text-xs text-error">
          {error}
        </div>
      )}

      {showNewForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-border bg-surface p-4 space-y-3 max-w-2xl"
        >
          <div className="text-xs font-semibold text-text">Create Evaluation Dataset</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dataset name (e.g. Policy QA v1)"
              className="rounded-md border border-border bg-bg px-3 py-2 text-xs text-text focus:outline-none focus:border-accent/60"
            />
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="rounded-md border border-border bg-bg px-3 py-2 text-xs text-text focus:outline-none focus:border-accent/60"
            >
              <option value="">All indexed documents</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.filename}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={questionsText}
            onChange={(e) => setQuestionsText(e.target.value)}
            rows={4}
            placeholder="Enter one test question per line..."
            className="w-full rounded-md border border-border bg-bg px-3 py-2 text-xs text-text focus:outline-none focus:border-accent/60"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-3 py-1.5 rounded-md border border-border text-xs text-text-muted hover:text-text"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || !questionsText.trim()}
              className="px-3 py-1.5 rounded-md bg-accent text-[#0B0D10] text-xs font-semibold disabled:opacity-40"
            >
              Save Dataset
            </button>
          </div>
        </form>
      )}

      {/* Latest Run Results or Honest Empty State */}
      {!latestRun ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface/50 p-10 text-center space-y-2">
          <div className="text-sm font-semibold text-text">No evaluation runs recorded yet</div>
          <p className="text-xs text-text-muted max-w-md mx-auto">
            Create an evaluation dataset and execute it against the live Self-RAG backend to populate real quality and latency metrics. Zero synthetic scores are displayed.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-xs font-semibold text-text">Latest Run: {latestRun.dataset_name}</div>
                <div className="text-[10px] font-mono text-text-muted">
                  {formatDateTime(latestRun.created_at)} · {latestRun.item_count} questions
                </div>
              </div>
              <div className="text-[11px] font-mono text-text-muted">
                Avg Total: {formatDuration(latestRun.summary.avg_total_latency_ms)}
              </div>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                  <XAxis dataKey="metric" stroke="#8793A3" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#8793A3" fontSize={11} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10141A',
                      border: '1px solid #202938',
                      borderRadius: 6,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="score" fill="#5EEAD4" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5 text-xs font-mono">
            <div className="text-[10px] uppercase tracking-wider text-text-muted">Run Summary</div>
            <Row label="Context Precision" value={pct(latestRun.summary.context_precision)} />
            <Row label="Context Recall" value={pct(latestRun.summary.context_recall)} />
            <Row label="Faithfulness" value={pct(latestRun.summary.faithfulness)} />
            <Row label="Answer Relevancy" value={pct(latestRun.summary.answer_relevancy)} />
            <Row label="Avg Retrieval" value={formatDuration(latestRun.summary.avg_retrieval_latency_ms)} />
            <Row label="Avg Generation" value={formatDuration(latestRun.summary.avg_generation_latency_ms)} />
            <Row label="Total Tokens" value={String(latestRun.summary.total_tokens)} />
          </div>
        </div>
      )}

      {/* Datasets List */}
      <div className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-border text-xs font-mono uppercase tracking-wider text-text-muted">
          Datasets ({datasets.length})
        </div>
        {datasets.length === 0 ? (
          <div className="p-8 text-center text-xs text-text-muted">
            No evaluation datasets created yet. Click &quot;New Dataset&quot; to add test questions.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {datasets.map((ds) => (
              <div
                key={ds.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-text truncate">{ds.name}</div>
                  <div className="text-[10px] font-mono text-text-muted mt-0.5">
                    {ds.items.length} questions · created {formatDateTime(ds.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void handleRun(ds.id)}
                    disabled={runningId !== null}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-accent/40 bg-accent-dim text-accent text-[11px] font-medium hover:bg-accent/20 disabled:opacity-40"
                  >
                    {runningId === ds.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                    Run
                  </button>
                  <button
                    onClick={() => void onDeleteDataset(ds.id)}
                    className="p-1.5 rounded border border-border text-text-muted hover:text-error hover:border-error/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `${(v * 100).toFixed(1)}%`;
}

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between py-1 border-b border-border/50 last:border-none">
    <span className="text-text-muted font-sans">{label}</span>
    <span className="text-text">{value}</span>
  </div>
);
