import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Database,
  FileText,
  GitBranch,
  MessageSquare,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import type { OverviewResponse } from '../../types/documents';
import type { NavRoute } from '../layout/Sidebar';
import { formatDateTime, formatDuration } from '../../utils/format';

interface OverviewPageProps {
  overview: OverviewResponse | null;
  onNavigate: (route: NavRoute) => void;
  onOpenExecution: (executionId: string) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  overview,
  onNavigate,
  onOpenExecution,
}) => {
  const recent = (overview?.recent_executions || []) as Array<Record<string, unknown>>;

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-text">Platform Overview</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Real-time telemetry from your FastAPI Self-RAG engine, FAISS vector index, and Gemini pipeline.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('documents')}
            className="px-3 py-1.5 rounded-md border border-border bg-surface text-xs font-medium text-text hover:bg-surface-2 transition-colors"
          >
            Manage Documents
          </button>
          <button
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-[#0B0D10] text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            Open Live Chat <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* API Key Alert */}
      {overview && !overview.config.api_key_configured && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3.5 flex items-start gap-2.5 text-xs text-warning">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold">Google Gemini API Key Not Configured</div>
            <p className="text-warning/85 mt-0.5">
              Set <code className="font-mono px-1 rounded bg-bg/50">GOOGLE_API_KEY</code> or{' '}
              <code className="font-mono px-1 rounded bg-bg/50">GEMINI_API_KEY</code> in{' '}
              <code className="font-mono px-1 rounded bg-bg/50">backend/.env</code> and restart the backend to run live LLM generations and grading.
            </p>
          </div>
          <button
            onClick={() => onNavigate('settings')}
            className="px-2.5 py-1 rounded border border-warning/40 text-[11px] font-medium hover:bg-warning/15 shrink-0"
          >
            Settings
          </button>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Indexed Documents"
          value={overview ? overview.documents_count : '—'}
          sub={overview ? `${overview.ready_documents_count} ready · ${overview.total_chunks} chunks` : 'Loading...'}
          icon={FileText}
        />
        <KpiCard
          label="Total Executions"
          value={overview ? overview.total_executions : '—'}
          sub={
            overview
              ? `${overview.completed_executions} completed · ${overview.failed_executions} failed`
              : 'Loading...'
          }
          icon={Activity}
        />
        <KpiCard
          label="Grounding Pass Rate"
          value={overview?.grounding_pass_rate != null ? `${overview.grounding_pass_rate}%` : '—'}
          sub={overview?.completed_executions ? 'Verified by hallucination grader' : 'No executions yet'}
          icon={ShieldCheck}
        />
        <KpiCard
          label="Avg Execution Latency"
          value={formatDuration(overview?.avg_latency_ms)}
          sub={overview ? `${overview.total_rewrites} query rewrites · ${overview.total_tokens} tokens` : 'Loading...'}
          icon={Zap}
        />
      </div>

      {/* System Architecture Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-border bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h2 className="text-xs font-mono uppercase tracking-wider text-text-muted">
              Recent Executions
            </h2>
            <button
              onClick={() => onNavigate('history')}
              className="text-[11px] font-mono text-accent hover:underline"
            >
              View all
            </button>
          </div>
          {recent.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-muted">
              No pipeline executions recorded yet. Ask a question in Chat to generate your first live trace.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {recent.map((ex) => {
                const status = String(ex.status || 'UNKNOWN');
                const execId = String(ex.execution_id || '');
                return (
                  <button
                    key={execId}
                    onClick={() => onOpenExecution(execId)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-surface-2/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-text truncate">
                        {String(ex.question || 'Untitled query')}
                      </div>
                      <div className="text-[10px] font-mono text-text-muted mt-0.5">
                        {execId} · {formatDateTime(String(ex.started_at || ''))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[10px] text-text-muted">
                        {formatDuration(Number(ex.duration_ms ?? 0))}
                      </span>
                      <span
                        className={clsx(
                          'px-2 py-0.5 rounded border text-[10px] font-mono',
                          status === 'COMPLETED' && 'border-success/35 bg-success/10 text-success',
                          status === 'FAILED' && 'border-error/35 bg-error/10 text-error',
                          status !== 'COMPLETED' && status !== 'FAILED' && 'border-warning/35 bg-warning/10 text-warning',
                        )}
                      >
                        {status}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <h2 className="text-xs font-mono uppercase tracking-wider text-text-muted">
            Active Stack
          </h2>
          <div className="space-y-2 text-xs">
            <SpecRow label="LLM Provider" value={overview?.config.llm_provider || 'Google Gemini'} />
            <SpecRow label="Active Model" value={overview?.config.llm_model || '—'} mono />
            <SpecRow label="Embeddings" value={overview?.config.embedding_model || 'gemini-embedding-001'} mono />
            <SpecRow label="Vector Store" value={overview?.config.vector_db || 'FAISS'} />
            <SpecRow label="Hybrid Top-K" value={String(overview?.config.top_k ?? 6)} mono />
            <SpecRow label="Max Rewrites" value={String(overview?.config.max_rewrites ?? 2)} mono />
            <SpecRow label="Max Revisions" value={String(overview?.config.max_revisions ?? 2)} mono />
          </div>
          <div className="pt-2 border-t border-border grid grid-cols-2 gap-2">
            <button
              onClick={() => onNavigate('workflow')}
              className="flex items-center justify-center gap-1.5 py-2 rounded-md border border-border bg-surface-2 text-[11px] text-text hover:border-accent/40"
            >
              <GitBranch className="w-3.5 h-3.5 text-accent" /> Explorer
            </button>
            <button
              onClick={() => onNavigate('chat')}
              className="flex items-center justify-center gap-1.5 py-2 rounded-md border border-border bg-surface-2 text-[11px] text-text hover:border-accent/40"
            >
              <MessageSquare className="w-3.5 h-3.5 text-accent" /> Chat
            </button>
          </div>
        </div>
      </div>

      {/* Quick hint */}
      <div className="rounded-lg border border-border bg-surface/60 px-4 py-3 flex items-center gap-2.5 text-xs text-text-muted">
        <Database className="w-4 h-4 text-accent shrink-0" />
        <span>
          All telemetry shown above is read directly from backend storage — no simulated events or placeholder evaluation scores are used.
        </span>
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string | number;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = ({ label, value, sub, icon: Icon }) => (
  <div className="rounded-xl border border-border bg-surface p-4">
    <div className="flex items-center justify-between text-text-muted">
      <span className="text-[11px] font-medium">{label}</span>
      <Icon className="w-4 h-4 text-accent" />
    </div>
    <div className="text-2xl font-mono font-semibold text-text mt-2 tracking-tight">{value}</div>
    <div className="text-[11px] text-text-muted mt-1 truncate">{sub}</div>
  </div>
);

const SpecRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex items-center justify-between gap-2 py-1 border-b border-border/50 last:border-none">
    <span className="text-text-muted">{label}</span>
    <span className={clsx('text-text text-right truncate max-w-[180px]', mono && 'font-mono text-[11px]')}>
      {value}
    </span>
  </div>
);
