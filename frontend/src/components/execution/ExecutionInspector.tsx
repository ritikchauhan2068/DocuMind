import React, { useEffect, useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  GitCommitHorizontal,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  ExecutionEvent,
  ExecutionMetrics,
  QueryTransformation,
  ValidationState,
} from '../../types/execution';
import { eventLabel, formatDuration, formatTime } from '../../utils/format';

interface ExecutionInspectorProps {
  executionId: string | null;
  status: string;
  events: ExecutionEvent[];
  metrics: ExecutionMetrics | null;
  validation: ValidationState | null;
  queryTransformations: QueryTransformation[];
  originalQuery: string;
  error?: string | null;
  onSelectNode?: (nodeId: string) => void;
}

export const ExecutionInspector: React.FC<ExecutionInspectorProps> = ({
  executionId,
  status,
  events,
  metrics,
  validation,
  queryTransformations,
  originalQuery,
  error,
  onSelectNode,
}) => {
  const timelineEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (status === 'RUNNING') {
      timelineEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events.length, status]);

  const statusColor =
    status === 'COMPLETED'
      ? 'text-success border-success/35 bg-success/10'
      : status === 'RUNNING'
        ? 'text-accent border-accent/35 bg-accent-dim'
        : status === 'FAILED'
          ? 'text-error border-error/35 bg-error/10'
          : status === 'CANCELLED'
            ? 'text-warning border-warning/35 bg-warning/10'
            : 'text-text-muted border-border bg-surface-2';

  return (
    <aside className="h-full flex flex-col bg-surface border-l border-border overflow-hidden">
      {/* Header */}
      <div className="h-12 px-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-accent shrink-0" />
          <span className="text-xs font-semibold text-text truncate">Execution Inspector</span>
        </div>
        <span className={clsx('px-2 py-0.5 rounded border text-[10px] font-mono uppercase shrink-0', statusColor)}>
          {status || 'IDLE'}
        </span>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto divide-y divide-border text-xs">
        {/* A. Execution Summary */}
        <section className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
              Execution Summary
            </h3>
            {executionId && (
              <span className="font-mono text-[10px] text-text-muted truncate max-w-[140px]">
                {executionId}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <MetricTile label="Nodes Executed" value={metrics?.total_nodes_executed ?? 0} />
            <MetricTile label="Total Time" value={formatDuration(metrics?.total_execution_ms)} />
            <MetricTile label="Retrieval Tries" value={metrics?.retrieval_attempts ?? 0} />
            <MetricTile label="Query Rewrites" value={metrics?.rewrite_count ?? 0} />
            <MetricTile label="Chunks Retrieved" value={metrics?.retrieved_chunk_count ?? 0} />
            <MetricTile
              label="Accepted / Rejected"
              value={`${metrics?.accepted_chunk_count ?? 0} / ${metrics?.rejected_chunk_count ?? 0}`}
            />
          </div>

          {error && (
            <div className="rounded-md border border-error/40 bg-error/10 p-2.5 text-[11px] text-error break-words">
              {error}
            </div>
          )}
        </section>

        {/* B. Live Event Timeline */}
        <section className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-mono uppercase tracking-wider text-text-muted">
              Live Event Timeline
            </h3>
            <span className="font-mono text-[10px] text-text-muted">{events.length} events</span>
          </div>

          {events.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-3 text-center text-[11px] text-text-muted">
              Submit a question to stream real-time backend execution events.
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto space-y-1 pr-1 font-mono text-[11px]">
              {events
                .filter((e) => e.event_type !== 'trace_snapshot')
                .map((evt, idx) => {
                  const isErr = evt.event_type === 'node_failed' || evt.event_type === 'execution_failed';
                  const isWarn =
                    evt.event_type === 'query_rewritten' ||
                    (evt.event_type === 'node_completed' && evt.data.status === 'WARNING');
                  const isSkip = evt.event_type === 'node_skipped';
                  const isOk =
                    evt.event_type === 'execution_completed' ||
                    (evt.event_type === 'node_completed' && !isWarn);
                  return (
                    <button
                      key={`${evt.timestamp}-${idx}`}
                      onClick={() => evt.node && onSelectNode?.(evt.node)}
                      className={clsx(
                        'w-full text-left flex items-start gap-2 rounded px-1.5 py-1 hover:bg-surface-2 transition-colors',
                        isErr && 'text-error',
                        isWarn && 'text-warning',
                        isSkip && 'text-text-muted/65',
                        isOk && 'text-text',
                        !isErr && !isWarn && !isSkip && !isOk && 'text-text-muted',
                      )}
                    >
                      <span className="text-[10px] text-text-muted shrink-0 mt-0.5">
                        [{formatTime(evt.timestamp)}]
                      </span>
                      <span className="break-words leading-snug">
                        {eventLabel(evt.event_type, evt.node, evt.data)}
                      </span>
                    </button>
                  );
                })}
              <div ref={timelineEndRef} />
            </div>
          )}
        </section>

        {/* C. Query Transformation */}
        <section className="p-3.5 space-y-2">
          <h3 className="text-[10px] font-mono uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <RefreshCw className="w-3 h-3" /> Query Transformation
          </h3>
          {!originalQuery && queryTransformations.length === 0 ? (
            <div className="text-[11px] text-text-muted">No query processed yet.</div>
          ) : (
            <div className="space-y-2">
              {originalQuery && (
                <div className="rounded-md bg-surface-2 border border-border p-2.5">
                  <div className="text-[10px] font-mono text-text-muted uppercase">Original Query</div>
                  <div className="text-[11px] text-text mt-1">{originalQuery}</div>
                </div>
              )}
              {queryTransformations.map((qt, i) => (
                <div key={i} className="rounded-md bg-warning/5 border border-warning/30 p-2.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-warning uppercase">
                    <span className="flex items-center gap-1">
                      <GitCommitHorizontal className="w-3 h-3" />
                      {qt.stage}
                    </span>
                    <span>#{qt.attempt}</span>
                  </div>
                  <div className="text-[11px] text-text mt-1">{qt.rewritten}</div>
                  {qt.reason && <div className="text-[10px] text-text-muted mt-1">{qt.reason}</div>}
                </div>
              ))}
              {originalQuery && queryTransformations.length === 0 && (
                <div className="text-[11px] text-text-muted">No rewrites required.</div>
              )}
            </div>
          )}
        </section>

        {/* D. Validation Inspector */}
        <section className="p-3.5 space-y-2">
          <h3 className="text-[10px] font-mono uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3" /> Validation Inspector
          </h3>
          <div className="space-y-1.5">
            <ValidationRow
              label="Retrieval Relevance"
              value={validation?.retrieval_relevance || 'PENDING'}
            />
            <ValidationRow
              label="Answer Grounding"
              value={validation?.hallucination_check?.status || 'PENDING'}
            />
            <ValidationRow
              label="Answer Relevance"
              value={validation?.answer_relevance?.status || 'PENDING'}
            />
            <ValidationRow
              label="Final Validation"
              value={validation?.final_status || 'PENDING'}
              highlight
            />
          </div>

          {validation?.hallucination_check?.unsupported_claims &&
            validation.hallucination_check.unsupported_claims.length > 0 && (
              <div className="mt-2 rounded-md border border-warning/35 bg-warning/10 p-2.5">
                <div className="text-[10px] font-mono uppercase text-warning mb-1">
                  Flagged Unsupported Claims
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-text">
                  {validation.hallucination_check.unsupported_claims.map((claim, i) => (
                    <li key={i}>{claim}</li>
                  ))}
                </ul>
              </div>
            )}
        </section>
      </div>
    </aside>
  );
};

const MetricTile: React.FC<{ label: string; value: string | number }> = ({ label, value }) => (
  <div className="rounded-md border border-border bg-surface-2 px-2.5 py-2">
    <div className="text-[10px] text-text-muted truncate">{label}</div>
    <div className="text-xs font-mono font-semibold text-text mt-0.5">{value}</div>
  </div>
);

const ValidationRow: React.FC<{ label: string; value: string; highlight?: boolean }> = ({
  label,
  value,
  highlight,
}) => {
  const v = value.toUpperCase();
  const isOk = v === 'RELEVANT' || v === 'FULLY SUPPORTED' || v === 'PASSED' || v === 'DIRECT_RESPONSE';
  const isWarn =
    v === 'PARTIALLY SUPPORTED' ||
    v === 'PARTIALLY_RELEVANT' ||
    v === 'PARTIAL_EVIDENCE' ||
    v === 'ABSTAINED' ||
    v === 'CANCELLED';
  const isErr = v === 'IRRELEVANT' || v === 'UNSUPPORTED' || v === 'FAILED';

  const Icon = isOk ? CheckCircle2 : isErr ? XCircle : isWarn ? AlertTriangle : null;

  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 border',
        highlight ? 'bg-surface-2 border-border-strong' : 'bg-bg/40 border-border',
      )}
    >
      <span className="text-[11px] text-text-muted">{label}</span>
      <span
        className={clsx(
          'flex items-center gap-1 font-mono text-[10px] font-semibold',
          isOk && 'text-success',
          isWarn && 'text-warning',
          isErr && 'text-error',
          !isOk && !isWarn && !isErr && 'text-text-muted',
        )}
      >
        {Icon && <Icon className="w-3 h-3" />}
        {v}
      </span>
    </div>
  );
};
