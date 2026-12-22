import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  GitBranch,
  MinusCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { ChatMessageItem, CitationItem } from '../../types/execution';
import { answerModeMeta, formatDuration } from '../../utils/format';

interface ChatMessageProps {
  message: ChatMessageItem;
  onOpenCitation: (citation: CitationItem) => void;
  onInspectTrace?: (message: ChatMessageItem) => void;
  onRetry?: (message: ChatMessageItem) => void;
  onCopy?: (text: string) => void;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({
  message,
  onOpenCitation,
  onInspectTrace,
  onRetry,
  onCopy,
}) => {
  const [traceOpen, setTraceOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const isUser = message.role === 'user';

  const handleCopy = () => {
    onCopy?.(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-xl rounded-tr-sm bg-surface-3 border border-border-strong px-3.5 py-2.5 text-[13px] text-text leading-relaxed whitespace-pre-wrap">
          {message.content}
        </div>
      </div>
    );
  }

  const modeMeta =
    message.status === 'error' || message.error
      ? { label: 'Execution Failed', tone: 'error' as const }
      : message.status === 'cancelled'
        ? { label: 'Execution Cancelled', tone: 'warning' as const }
        : answerModeMeta(message.answerMode);
  const ModeIcon =
    message.status === 'error' || message.error
      ? XCircle
      : modeMeta.tone === 'success'
        ? ShieldCheck
        : modeMeta.tone === 'warning'
          ? AlertTriangle
          : modeMeta.tone === 'error'
            ? MinusCircle
            : Sparkles;

  const citations = message.citations || [];

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[96%] rounded-xl rounded-tl-sm bg-surface border border-border overflow-hidden">
        {/* Top bar: answer mode + status */}
        <div className="px-3.5 py-2 border-b border-border/70 flex items-center justify-between gap-2 bg-surface-2/50">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={clsx(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-medium shrink-0',
                modeMeta.tone === 'success' && 'border-success/35 bg-success/10 text-success',
                modeMeta.tone === 'warning' && 'border-warning/35 bg-warning/10 text-warning',
                modeMeta.tone === 'error' && 'border-error/35 bg-error/10 text-error',
                modeMeta.tone === 'neutral' && 'border-border-strong bg-surface-2 text-text-muted',
              )}
            >
              <ModeIcon className="w-3 h-3" />
              {modeMeta.label}
            </span>
            {message.responseMode && (
              <span
                className={clsx(
                  'px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase shrink-0',
                  message.cacheHit
                    ? 'border-accent/40 bg-accent-dim text-accent'
                    : 'border-border bg-surface-2 text-text-muted',
                )}
              >
                {message.responseMode}
              </span>
            )}
            {message.status === 'streaming' && (
              <span className="text-[10px] font-mono text-accent flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-accent dm-dot-running" />
                Executing pipeline...
              </span>
            )}
            {message.trace?.duration_ms != null && message.status !== 'streaming' && (
              <span className="text-[10px] font-mono text-text-muted">
                {formatDuration(message.trace.duration_ms)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {message.content && (
              <button
                onClick={handleCopy}
                title="Copy answer"
                className="p-1 rounded text-text-muted hover:text-text hover:bg-surface-3 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
            {onRetry && message.status !== 'streaming' && (
              <button
                onClick={() => onRetry(message)}
                title="Retry execution"
                className="p-1 rounded text-text-muted hover:text-text hover:bg-surface-3 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="px-4 py-3 text-[13px] text-text leading-relaxed">
          {message.error ? (
            <div className="flex items-start gap-2 text-error">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="break-words">{message.error}</div>
            </div>
          ) : message.content ? (
            <div className="dm-markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
            </div>
          ) : message.status === 'streaming' ? (
            <div className="space-y-2 py-1">
              <div className="h-3 w-3/4 rounded bg-surface-3 animate-pulse" />
              <div className="h-3 w-1/2 rounded bg-surface-3 animate-pulse" />
            </div>
          ) : (
            <span className="text-text-muted text-xs">No response generated.</span>
          )}
        </div>

        {/* Citations strip */}
        {citations.length > 0 && (
          <div className="px-3.5 py-2 border-t border-border/70 bg-surface-2/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {citations.map((cit) => (
                  <button
                    key={cit.id}
                    onClick={() => onOpenCitation(cit)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface hover:border-accent/50 hover:text-accent text-[11px] font-mono text-text-muted transition-colors"
                    title={`${cit.document_name} — Page ${cit.page}`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>[{cit.id}]</span>
                    <span className="text-text">p.{cit.page}</span>
                  </button>
                ))}
              </div>
              <button
                onClick={() => setSourcesOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-[10px] font-mono text-text-muted hover:text-text shrink-0"
              >
                Sources {sourcesOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>

            {sourcesOpen && (
              <div className="mt-2 space-y-1.5">
                {citations.map((cit) => (
                  <button
                    key={cit.id}
                    onClick={() => onOpenCitation(cit)}
                    className="w-full text-left rounded-md border border-border bg-bg/60 hover:border-accent/40 p-2 transition-colors"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-text-muted mb-1">
                      <span className="text-accent">
                        [{cit.id}] {cit.document_name} · Page {cit.page}
                      </span>
                      <span>score {cit.score.toFixed(3)}</span>
                    </div>
                    <p className="text-[11px] text-text-muted line-clamp-2">{cit.excerpt}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Expandable workflow trace summary */}
        {message.trace && (
          <div className="px-3.5 py-2 border-t border-border/70 bg-surface-2/20">
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => setTraceOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-mono text-text-muted hover:text-text"
              >
                <GitBranch className="w-3 h-3 text-accent" />
                <span>
                  {message.trace.metrics.total_nodes_executed} nodes ·{' '}
                  {message.trace.metrics.retrieval_attempts} retrieval ·{' '}
                  {message.trace.metrics.rewrite_count} rewrites ·{' '}
                  {message.trace.validation.final_status}
                </span>
                {traceOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {onInspectTrace && (
                <button
                  onClick={() => onInspectTrace(message)}
                  className="text-[10px] font-mono text-accent hover:underline"
                >
                  Open in Graph
                </button>
              )}
            </div>

            {traceOpen && (
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono">
                <div className="rounded border border-border bg-bg/50 px-2 py-1.5">
                  <div className="text-text-muted">Retrieval</div>
                  <div className="text-text mt-0.5">{formatDuration(message.trace.metrics.retrieval_latency_ms)}</div>
                </div>
                <div className="rounded border border-border bg-bg/50 px-2 py-1.5">
                  <div className="text-text-muted">Generation</div>
                  <div className="text-text mt-0.5">{formatDuration(message.trace.metrics.generation_latency_ms)}</div>
                </div>
                <div className="rounded border border-border bg-bg/50 px-2 py-1.5">
                  <div className="text-text-muted">Accepted / Rej</div>
                  <div className="text-text mt-0.5">
                    {message.trace.metrics.accepted_chunk_count} / {message.trace.metrics.rejected_chunk_count}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg/50 px-2 py-1.5">
                  <div className="text-text-muted">Tokens</div>
                  <div className="text-text mt-0.5">{message.trace.metrics.token_usage?.total_tokens || 0}</div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
