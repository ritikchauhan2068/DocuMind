import React, { useMemo, useState } from 'react';
import { GitBranch, Search, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import type { ExecutionSummary } from '../../types/execution';
import { formatDateTime, formatDuration } from '../../utils/format';

interface ExecutionHistoryPageProps {
  executions: ExecutionSummary[];
  onInspect: (executionId: string) => void;
  onDelete: (executionId: string) => Promise<void>;
}

export const ExecutionHistoryPage: React.FC<ExecutionHistoryPageProps> = ({
  executions,
  onInspect,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(() => {
    return executions.filter((ex) => {
      if (statusFilter !== 'ALL' && ex.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        (ex.question || '').toLowerCase().includes(q) ||
        (ex.execution_id || '').toLowerCase().includes(q)
      );
    });
  }, [executions, search, statusFilter]);

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-text">Execution History</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Inspect past Self-RAG execution traces, conditional decisions, retries, and latency metrics.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search query or ID..."
              className="bg-transparent text-xs text-text focus:outline-none w-44"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-text focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-2 border-b border-border text-[10px] font-mono uppercase tracking-wider text-text-muted">
              <tr>
                <th className="py-2.5 px-4">Execution</th>
                <th className="py-2.5 px-3">Question</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Validation</th>
                <th className="py-2.5 px-3">Rewrites</th>
                <th className="py-2.5 px-3">Chunks (A/R)</th>
                <th className="py-2.5 px-3">Duration</th>
                <th className="py-2.5 px-3">Started</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-text-muted">
                    No matching execution traces found.
                  </td>
                </tr>
              ) : (
                filtered.map((ex) => (
                  <tr key={ex.execution_id} className="hover:bg-surface-2/50 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-accent whitespace-nowrap">
                      {ex.execution_id}
                    </td>
                    <td className="py-2.5 px-3 max-w-[280px] truncate text-text">
                      {ex.question}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={clsx(
                          'px-2 py-0.5 rounded border text-[10px] font-mono',
                          ex.status === 'COMPLETED' && 'border-success/35 bg-success/10 text-success',
                          ex.status === 'FAILED' && 'border-error/35 bg-error/10 text-error',
                          ex.status === 'CANCELLED' && 'border-warning/35 bg-warning/10 text-warning',
                        )}
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[10px] text-text-muted">
                      {ex.validation?.final_status || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-text">
                      {ex.metrics?.rewrite_count ?? 0}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-text">
                      {ex.metrics?.accepted_chunk_count ?? 0} / {ex.metrics?.rejected_chunk_count ?? 0}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-text whitespace-nowrap">
                      {formatDuration(ex.duration_ms)}
                    </td>
                    <td className="py-2.5 px-3 text-text-muted whitespace-nowrap">
                      {formatDateTime(ex.started_at)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => onInspect(ex.execution_id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] text-text-muted hover:text-accent hover:border-accent/40 mr-1.5"
                      >
                        <GitBranch className="w-3 h-3" /> Trace
                      </button>
                      <button
                        onClick={() => void onDelete(ex.execution_id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-[11px] text-text-muted hover:text-error hover:border-error/40"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
