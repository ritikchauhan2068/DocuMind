export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('en-GB', { hour12: false });
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function eventLabel(eventType: string, node: string | null, data: Record<string, unknown>): string {
  switch (eventType) {
    case 'execution_started':
      return 'Query received and trace initialized.';
    case 'node_started':
      return `${formatNodeName(node)} started.`;
    case 'node_completed': {
      const dur = data.duration_ms != null ? ` (${formatDuration(Number(data.duration_ms))})` : '';
      const edge = data.edge_label ? ` → ${String(data.edge_label)}` : '';
      return `${formatNodeName(node)} completed${edge}${dur}.`;
    }
    case 'node_skipped':
      return `${formatNodeName(node)} skipped.`;
    case 'node_failed':
      return `${formatNodeName(node)} failed: ${String(data.error || 'Unknown error')}`;
    case 'retrieval_completed':
      return `Retrieved ${String(data.hybrid_count ?? 0)} hybrid chunks (${String(data.dense_count ?? 0)} dense, ${String(data.keyword_count ?? 0)} keyword).`;
    case 'document_graded':
      return `Chunk p.${String(data.page ?? '?')} graded ${String(data.grade ?? 'UNKNOWN')}.`;
    case 'query_rewritten':
      return `Query rewritten (attempt ${String(data.attempt ?? 1)}).`;
    case 'answer_generated':
      return 'Draft answer generated.';
    case 'hallucination_check_completed':
      return `Grounding check: ${String(data.status ?? 'DONE')}.`;
    case 'answer_validation_completed':
      return `Answer relevance: ${String(data.status ?? 'DONE')}.`;
    case 'execution_completed':
      return `Execution completed in ${formatDuration(Number(data.duration_ms ?? 0))}.`;
    case 'execution_failed':
      return data.cancelled
        ? 'Execution cancelled by user.'
        : `Execution failed: ${String(data.error || 'Unknown error')}`;
    default:
      return `${eventType}`;
  }
}

export function formatNodeName(node: string | null | undefined): string {
  if (!node) return 'Pipeline';
  return node
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function answerModeMeta(mode?: string): { label: string; tone: 'success' | 'neutral' | 'warning' | 'error' } {
  switch (mode) {
    case 'document_grounded':
      return { label: 'Document Grounded', tone: 'success' };
    case 'general_no_retrieval':
      return { label: 'Direct Answer (No Retrieval)', tone: 'neutral' };
    case 'incomplete_evidence':
      return { label: 'Incomplete Evidence', tone: 'warning' };
    case 'abstained':
      return { label: 'Abstained — Insufficient Evidence', tone: 'error' };
    default:
      return { label: 'Response', tone: 'neutral' };
  }
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
