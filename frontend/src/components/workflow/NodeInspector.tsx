import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  MinusCircle,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { NodeRuntimeState, WorkflowNodeDef } from '../../types/workflow';
import { formatDuration, formatNodeName, formatTime } from '../../utils/format';

interface NodeInspectorProps {
  nodeDef: WorkflowNodeDef | null;
  runtime: NodeRuntimeState | null;
  onClose: () => void;
  onCopy?: (text: string) => void;
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  nodeDef,
  runtime,
  onClose,
  onCopy,
}) => {
  if (!nodeDef) return null;

  const status = runtime?.status || 'IDLE';
  const StatusIcon =
    status === 'COMPLETED'
      ? CheckCircle2
      : status === 'WARNING'
        ? AlertTriangle
        : status === 'FAILED'
          ? XCircle
          : status === 'SKIPPED'
            ? MinusCircle
            : Clock;

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-surface border-l border-border shadow-2xl flex flex-col">
      {/* Header */}
      <div className="h-14 px-4 border-b border-border flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-text truncate">
            {nodeDef.label || formatNodeName(nodeDef.id)}
          </div>
          <div className="text-[10px] font-mono text-text-muted uppercase tracking-wider truncate">
            {nodeDef.id}
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-2"
          aria-label="Close node inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        <p className="text-text-muted leading-relaxed">{nodeDef.description}</p>

        {/* Status badge row */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-border bg-surface-2 p-2.5">
            <div className="text-[10px] font-mono uppercase text-text-muted">Status</div>
            <div
              className={clsx(
                'mt-1 flex items-center gap-1.5 font-mono font-semibold',
                status === 'COMPLETED' && 'text-success',
                status === 'RUNNING' && 'text-accent',
                status === 'WARNING' && 'text-warning',
                status === 'FAILED' && 'text-error',
                (status === 'IDLE' || status === 'SKIPPED') && 'text-text-muted',
              )}
            >
              <StatusIcon className="w-3.5 h-3.5" />
              {status}
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface-2 p-2.5">
            <div className="text-[10px] font-mono uppercase text-text-muted">Duration</div>
            <div className="mt-1 font-mono font-semibold text-text">
              {formatDuration(runtime?.duration_ms)}
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface-2 p-2.5">
            <div className="text-[10px] font-mono uppercase text-text-muted">Execution ID</div>
            <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[11px] text-text truncate">
              <span className="truncate">{runtime?.execution_id || '—'}</span>
              {runtime?.execution_id && onCopy && (
                <button
                  onClick={() => onCopy(runtime.execution_id)}
                  className="text-text-muted hover:text-accent shrink-0"
                  title="Copy execution ID"
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface-2 p-2.5">
            <div className="text-[10px] font-mono uppercase text-text-muted">Retry Count</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono font-semibold text-text">
              <RefreshCw className="w-3 h-3 text-text-muted" />
              {runtime?.retry_count ?? 0}
            </div>
          </div>
        </div>

        {/* Model & Timestamps */}
        <div className="rounded-md border border-border bg-surface-2 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-text-muted flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" /> Model
            </span>
            <span className="font-mono text-text">{runtime?.model || 'Deterministic / N/A'}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Started</span>
            <span className="font-mono text-text">{formatTime(runtime?.started_at)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Ended</span>
            <span className="font-mono text-text">{formatTime(runtime?.ended_at)}</span>
          </div>
        </div>

        {/* Error / Warning / Skip reason */}
        {runtime?.error && (
          <div className="rounded-md border border-error/40 bg-error/10 p-3 text-error">
            <div className="font-mono text-[10px] uppercase font-semibold mb-1">Error Details</div>
            <div className="break-words leading-relaxed">{runtime.error}</div>
          </div>
        )}

        {runtime?.warning && (
          <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-warning">
            <div className="font-mono text-[10px] uppercase font-semibold mb-1">Warning</div>
            <div className="break-words leading-relaxed">{runtime.warning}</div>
          </div>
        )}

        {status === 'SKIPPED' && runtime?.reason && (
          <div className="rounded-md border border-border bg-surface-2 p-3 text-text-muted">
            <div className="font-mono text-[10px] uppercase font-semibold mb-1">Skip Reason</div>
            <div>{runtime.reason}</div>
          </div>
        )}

        {/* Input Summary */}
        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-text-muted mb-1.5">
            Input Summary
          </div>
          <pre className="rounded-md border border-border bg-bg p-3 text-[11px] font-mono text-text overflow-x-auto max-h-48">
            {runtime?.input_summary ? JSON.stringify(runtime.input_summary, null, 2) : 'No input recorded.'}
          </pre>
        </div>

        {/* Output Summary */}
        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-text-muted mb-1.5">
            Output Summary
          </div>
          <pre className="rounded-md border border-border bg-bg p-3 text-[11px] font-mono text-text overflow-x-auto max-h-56">
            {runtime?.output_summary ? JSON.stringify(runtime.output_summary, null, 2) : 'No output recorded.'}
          </pre>
        </div>
      </div>
    </div>
  );
};
