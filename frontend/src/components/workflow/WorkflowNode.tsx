import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Circle,
  Cpu,
  Database,
  FileCheck2,
  Filter,
  Flag,
  GitFork,
  Layers,
  MinusCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { NodeCategory, NodeRuntimeState, NodeStatus } from '../../types/workflow';
import { formatDuration } from '../../utils/format';

export interface WorkflowNodeData extends Record<string, unknown> {
  id: string;
  label: string;
  category: NodeCategory;
  description: string;
  runtime?: NodeRuntimeState;
  selectedNode?: boolean;
  dimmed?: boolean;
}

function getCategoryIcon(id: string, category: NodeCategory) {
  switch (id) {
    case 'START':
      return Play;
    case 'END':
      return Flag;
    case 'QUERY_ANALYZER':
      return Brain;
    case 'RETRIEVAL_DECISION':
      return GitFork;
    case 'HYBRID_RETRIEVAL':
    case 'CORRECTIVE_RETRIEVAL':
      return Database;
    case 'DOCUMENT_RELEVANCE_GRADER':
    case 'ANSWER_RELEVANCE_GRADER':
      return FileCheck2;
    case 'QUERY_REWRITER':
      return RefreshCw;
    case 'CONTEXT_FILTER':
      return Filter;
    case 'RERANKER':
      return Layers;
    case 'CONTEXT_ASSEMBLER':
      return Cpu;
    case 'ANSWER_GENERATOR':
    case 'DIRECT_GENERATION':
      return Sparkles;
    case 'HALLUCINATION_GRADER':
      return ShieldCheck;
    case 'ANSWER_REVISION':
      return RotateCcw;
    case 'ABSTAIN':
      return MinusCircle;
    default:
      if (category === 'evaluation') return ShieldCheck;
      if (category === 'retrieval') return Database;
      return Circle;
  }
}

function statusBadge(status: NodeStatus) {
  switch (status) {
    case 'RUNNING':
      return {
        border: 'border-accent dm-node-running',
        bg: 'bg-surface-2',
        dot: 'bg-accent dm-dot-running',
        text: 'text-accent',
        icon: null,
      };
    case 'COMPLETED':
      return {
        border: 'border-success/70',
        bg: 'bg-surface',
        dot: 'bg-success',
        text: 'text-success',
        icon: CheckCircle2,
      };
    case 'WARNING':
      return {
        border: 'border-warning/80',
        bg: 'bg-surface',
        dot: 'bg-warning',
        text: 'text-warning',
        icon: AlertTriangle,
      };
    case 'FAILED':
      return {
        border: 'border-error/85',
        bg: 'bg-surface',
        dot: 'bg-error',
        text: 'text-error',
        icon: XCircle,
      };
    case 'SKIPPED':
      return {
        border: 'border-border/60 border-dashed',
        bg: 'bg-surface/40 opacity-55',
        dot: 'bg-text-muted/40',
        text: 'text-text-muted',
        icon: MinusCircle,
      };
    default:
      return {
        border: 'border-border',
        bg: 'bg-surface',
        dot: 'bg-text-muted/50',
        text: 'text-text-muted',
        icon: null,
      };
  }
}

export const WorkflowNodeComponent: React.FC<NodeProps> = memo(({ data }) => {
  const d = data as WorkflowNodeData;
  const status: NodeStatus = d.runtime?.status || 'IDLE';
  const style = statusBadge(status);
  const CatIcon = getCategoryIcon(d.id, d.category);
  const StatusIcon = style.icon;
  const retryCount = d.runtime?.retry_count ?? 0;

  return (
    <div
      className={clsx(
        'w-[186px] rounded-lg border px-3 py-2.5 transition-all duration-200 cursor-pointer select-none',
        style.border,
        style.bg,
        d.selectedNode && 'ring-2 ring-accent/70 ring-offset-1 ring-offset-bg',
        d.dimmed && 'opacity-40',
        'hover:border-border-strong',
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-border-strong !border-bg"
      />
      <Handle
        type="target"
        id="bottom"
        position={Position.Bottom}
        className="!w-2 !h-2 !bg-border-strong !border-bg !opacity-0"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={clsx(
              'w-6 h-6 rounded flex items-center justify-center shrink-0 border',
              status === 'RUNNING'
                ? 'bg-accent-dim border-accent/40 text-accent'
                : status === 'COMPLETED'
                  ? 'bg-success/10 border-success/30 text-success'
                  : status === 'WARNING'
                    ? 'bg-warning/10 border-warning/30 text-warning'
                    : status === 'FAILED'
                      ? 'bg-error/10 border-error/30 text-error'
                      : 'bg-surface-2 border-border text-text-muted',
            )}
          >
            <CatIcon className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-text truncate leading-tight">
              {d.label}
            </div>
            <div className="text-[9px] font-mono uppercase tracking-wider text-text-muted mt-0.5 truncate">
              {d.category}
            </div>
          </div>
        </div>

        <div className="shrink-0 mt-0.5">
          {StatusIcon ? (
            <StatusIcon className={clsx('w-3.5 h-3.5', style.text)} />
          ) : (
            <span className={clsx('inline-block w-2 h-2 rounded-full', style.dot)} />
          )}
        </div>
      </div>

      {/* Footer status row */}
      <div className="mt-2 pt-1.5 border-t border-border/60 flex items-center justify-between gap-1 text-[10px] font-mono">
        <span className={clsx('uppercase tracking-wider', style.text)}>
          {status === 'RUNNING' ? 'running...' : status.toLowerCase()}
        </span>
        <div className="flex items-center gap-1.5 text-text-muted">
          {retryCount > 0 && (
            <span className="px-1 rounded bg-warning/15 text-warning border border-warning/30">
              r{retryCount}
            </span>
          )}
          {d.runtime?.duration_ms != null && status !== 'IDLE' && status !== 'SKIPPED' && (
            <span>{formatDuration(d.runtime.duration_ms)}</span>
          )}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !bg-border-strong !border-bg"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!w-2 !h-2 !bg-border-strong !border-bg !opacity-0"
      />
    </div>
  );
});

WorkflowNodeComponent.displayName = 'WorkflowNodeComponent';
