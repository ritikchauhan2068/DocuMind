import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  GitCompare,
  Loader2,
  Play,
  RotateCcw,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  ComparisonResponse,
  ExecutionSummary,
  ExecutionTrace,
} from '../../types/execution';
import type { ActiveEdge, NodeRuntimeState, WorkflowDefinition } from '../../types/workflow';
import { WorkflowCanvas } from './WorkflowCanvas';
import { ExecutionInspector } from '../execution/ExecutionInspector';
import { downloadJson, formatDuration } from '../../utils/format';

interface WorkflowExplorerProps {
  definition: WorkflowDefinition | null;
  activeTrace: ExecutionTrace | null;
  executions: ExecutionSummary[];
  onLoadExecution: (executionId: string) => Promise<void>;
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
  onRunComparison: (question: string) => Promise<ComparisonResponse>;
  defaultDocIds?: string[];
}

export const WorkflowExplorer: React.FC<WorkflowExplorerProps> = ({
  definition,
  activeTrace,
  executions,
  onLoadExecution,
  onSelectNode,
  selectedNodeId,
  onRunComparison,
}) => {
  const [mode, setMode] = useState<'explore' | 'compare'>('explore');
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [compareQuery, setCompareQuery] = useState('');
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<ComparisonResponse | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  const traceEvents = useMemo(
    () => (activeTrace?.events || []).filter((e) => e.event_type !== 'trace_snapshot'),
    [activeTrace],
  );

  // Reconstruct partial nodeStates/activeEdges when stepping through replay
  const replayState = useMemo(() => {
    if (!activeTrace || replayIndex === null) {
      return {
        nodeStates: activeTrace?.node_states || {},
        activeEdges: activeTrace?.active_edges || [],
        events: traceEvents,
        highlightedNode: null as string | null,
      };
    }

    const slice = traceEvents.slice(0, replayIndex + 1);
    const ns: Record<string, NodeRuntimeState> = {};
    const ae: ActiveEdge[] = [];
    let lastNode: string | null = null;

    for (const evt of slice) {
      if (evt.node) lastNode = evt.node;
      if (evt.event_type === 'node_started' && evt.node) {
        ns[evt.node] = {
          ...(activeTrace.node_states[evt.node] || {
            node: evt.node,
            execution_id: evt.execution_id,
            input_summary: null,
            output_summary: null,
            started_at: evt.timestamp,
            ended_at: null,
            duration_ms: null,
            model: null,
            error: null,
            retry_count: 0,
          }),
          status: 'RUNNING',
        };
      } else if (evt.event_type === 'node_completed' && evt.node) {
        ns[evt.node] = {
          ...(activeTrace.node_states[evt.node] || {
            node: evt.node,
            execution_id: evt.execution_id,
            input_summary: null,
            output_summary: null,
            started_at: null,
            ended_at: evt.timestamp,
            duration_ms: null,
            model: null,
            error: null,
            retry_count: 0,
          }),
          status: String(evt.data.status || 'COMPLETED') as NodeRuntimeState['status'],
        };
        if (evt.data.next_node) {
          ae.push({
            source: evt.node,
            target: String(evt.data.next_node),
            label: evt.data.edge_label ? String(evt.data.edge_label) : undefined,
            timestamp: evt.timestamp,
          });
        }
      } else if (evt.event_type === 'node_skipped' && evt.node) {
        ns[evt.node] = {
          ...(activeTrace.node_states[evt.node] || {
            node: evt.node,
            execution_id: evt.execution_id,
            input_summary: null,
            output_summary: null,
            started_at: null,
            ended_at: evt.timestamp,
            duration_ms: 0,
            model: null,
            error: null,
            retry_count: 0,
          }),
          status: 'SKIPPED',
        };
      } else if (evt.event_type === 'node_failed' && evt.node) {
        ns[evt.node] = {
          ...(activeTrace.node_states[evt.node] || {
            node: evt.node,
            execution_id: evt.execution_id,
            input_summary: null,
            output_summary: null,
            started_at: null,
            ended_at: evt.timestamp,
            duration_ms: null,
            model: null,
            error: String(evt.data.error || ''),
            retry_count: 0,
          }),
          status: 'FAILED',
        };
      }
    }

    return { nodeStates: ns, activeEdges: ae, events: slice, highlightedNode: lastNode };
  }, [activeTrace, replayIndex, traceEvents]);

  const handleRunCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compareQuery.trim()) return;
    setComparing(true);
    setCompareError(null);
    try {
      const res = await onRunComparison(compareQuery.trim());
      setComparison(res);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="h-12 shrink-0 bg-surface border-b border-border px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex rounded-md border border-border bg-surface-2 p-0.5">
            <button
              onClick={() => setMode('explore')}
              className={clsx(
                'px-2.5 py-1 rounded text-[11px] font-medium transition-colors',
                mode === 'explore' ? 'bg-accent-dim text-accent' : 'text-text-muted hover:text-text',
              )}
            >
              Explorer & Replay
            </button>
            <button
              onClick={() => setMode('compare')}
              className={clsx(
                'px-2.5 py-1 rounded text-[11px] font-medium transition-colors flex items-center gap-1',
                mode === 'compare' ? 'bg-accent-dim text-accent' : 'text-text-muted hover:text-text',
              )}
            >
              <GitCompare className="w-3 h-3" /> Self-RAG vs Naive
            </button>
          </div>

          {mode === 'explore' && (
            <select
              value={activeTrace?.execution_id || ''}
              onChange={(e) => {
                setReplayIndex(null);
                if (e.target.value) void onLoadExecution(e.target.value);
              }}
              className="hidden sm:block bg-surface-2 border border-border rounded px-2.5 py-1 text-xs font-mono text-text max-w-[260px] truncate"
            >
              <option value="">Select execution trace...</option>
              {executions.map((ex) => (
                <option key={ex.execution_id} value={ex.execution_id}>
                  {ex.execution_id} · {ex.status} · {(ex.question || '').slice(0, 28)}
                </option>
              ))}
            </select>
          )}
        </div>

        {mode === 'explore' && activeTrace && (
          <div className="flex items-center gap-1.5">
            {/* Step Replay Controls */}
            <div className="flex items-center gap-1 rounded-md border border-border bg-surface-2 px-1.5 py-0.5">
              <button
                onClick={() =>
                  setReplayIndex((prev) =>
                    prev === null ? Math.max(0, traceEvents.length - 1) : Math.max(0, prev - 1),
                  )
                }
                disabled={traceEvents.length === 0 || replayIndex === 0}
                className="p-1 text-text-muted hover:text-text disabled:opacity-30"
                title="Previous step"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[10px] text-text px-1 min-w-[64px] text-center">
                {replayIndex === null
                  ? `Full (${traceEvents.length})`
                  : `Step ${replayIndex + 1}/${traceEvents.length}`}
              </span>
              <button
                onClick={() =>
                  setReplayIndex((prev) =>
                    prev === null ? 0 : Math.min(traceEvents.length - 1, prev + 1),
                  )
                }
                disabled={traceEvents.length === 0 || replayIndex === traceEvents.length - 1}
                className="p-1 text-text-muted hover:text-text disabled:opacity-30"
                title="Next step"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {replayIndex !== null && (
                <button
                  onClick={() => setReplayIndex(null)}
                  className="p-1 text-accent hover:text-text"
                  title="Show complete trace"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              onClick={() => downloadJson(`${activeTrace.execution_id}.json`, activeTrace)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface-2 text-[11px] font-mono text-text-muted hover:text-text hover:border-border-strong"
            >
              <Download className="w-3 h-3" /> Export
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      {mode === 'explore' ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 min-h-0">
            <WorkflowCanvas
              definition={definition}
              nodeStates={replayState.nodeStates}
              activeEdges={replayState.activeEdges}
              events={replayState.events}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              highlightedNodeId={replayState.highlightedNode}
            />
          </div>
          <div className="hidden lg:block w-[330px] shrink-0 min-h-0">
            <ExecutionInspector
              executionId={activeTrace?.execution_id || null}
              status={activeTrace?.status || 'IDLE'}
              events={replayState.events}
              metrics={activeTrace?.metrics || null}
              validation={activeTrace?.validation || null}
              queryTransformations={activeTrace?.query_transformations || []}
              originalQuery={activeTrace?.question || ''}
              error={activeTrace?.error}
              onSelectNode={onSelectNode}
            />
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5 lg:p-6 space-y-5">
          <form onSubmit={handleRunCompare} className="max-w-3xl flex gap-2">
            <input
              value={compareQuery}
              onChange={(e) => setCompareQuery(e.target.value)}
              placeholder="Enter a question to benchmark real Self-RAG vs Naive RAG execution..."
              className="flex-1 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs text-text focus:outline-none focus:border-accent/60"
            />
            <button
              type="submit"
              disabled={!compareQuery.trim() || comparing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-[#0B0D10] text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              {comparing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run Comparison
            </button>
          </form>

          {compareError && (
            <div className="max-w-3xl rounded-lg border border-error/40 bg-error/10 p-3 text-xs text-error">
              {compareError}
            </div>
          )}

          {!comparison ? (
            <div className="max-w-3xl rounded-xl border border-dashed border-border-strong p-10 text-center text-xs text-text-muted">
              No comparison run yet. Both pipelines execute live against your indexed documents and Gemini API — no numbers are fabricated.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Metrics side-by-side */}
              <div className="rounded-xl border border-border bg-surface overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-surface-2 border-b border-border text-[10px] font-mono uppercase text-text-muted">
                    <tr>
                      <th className="py-2.5 px-4">Metric</th>
                      <th className="py-2.5 px-4 text-accent">Self-RAG v2</th>
                      <th className="py-2.5 px-4">Naive RAG</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Retrieval Attempts</td>
                      <td className="py-2.5 px-4 text-text">{comparison.self_rag.metrics.retrieval_attempts}</td>
                      <td className="py-2.5 px-4 text-text">{comparison.naive_rag.retrieval_attempts}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Retrieved / Accepted Chunks</td>
                      <td className="py-2.5 px-4 text-text">
                        {comparison.self_rag.metrics.retrieved_chunk_count} / {comparison.self_rag.metrics.accepted_chunk_count}
                      </td>
                      <td className="py-2.5 px-4 text-text">
                        {comparison.naive_rag.retrieved_chunk_count} / {comparison.naive_rag.accepted_chunk_count} (unfiltered)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Unsupported Claims</td>
                      <td className="py-2.5 px-4 text-text">{comparison.self_rag.metrics.unsupported_claim_count}</td>
                      <td className="py-2.5 px-4 text-text-muted">Not checked</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Grounding Verification</td>
                      <td className="py-2.5 px-4 text-success">{comparison.self_rag.validation.final_status}</td>
                      <td className="py-2.5 px-4 text-text-muted">None</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Total Latency</td>
                      <td className="py-2.5 px-4 text-text">{formatDuration(comparison.self_rag.duration_ms)}</td>
                      <td className="py-2.5 px-4 text-text">{formatDuration(comparison.naive_rag.total_latency_ms)}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-sans text-text-muted">Token Usage</td>
                      <td className="py-2.5 px-4 text-text">{comparison.self_rag.metrics.token_usage.total_tokens}</td>
                      <td className="py-2.5 px-4 text-text">{comparison.naive_rag.token_usage.total_tokens}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Answers side-by-side */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-accent/35 bg-surface p-4 space-y-2">
                  <div className="text-xs font-mono uppercase text-accent">Self-RAG Answer</div>
                  <div className="text-xs text-text whitespace-pre-wrap leading-relaxed">
                    {comparison.self_rag.error || comparison.self_rag.answer || 'No answer returned.'}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
                  <div className="text-xs font-mono uppercase text-text-muted">Naive RAG Answer</div>
                  <div className="text-xs text-text whitespace-pre-wrap leading-relaxed">
                    {comparison.naive_rag.error || comparison.naive_rag.answer || 'No answer returned.'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
