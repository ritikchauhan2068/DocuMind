import React, { useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  GitBranch,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import clsx from 'clsx';
import type { DocumentRecord, KnowledgeBase } from '../../types/documents';
import type {
  ChatMessageItem,
  CitationItem,
  ExecutionEvent,
  ExecutionMetrics,
  QueryTransformation,
  ValidationState,
} from '../../types/execution';
import type { ActiveEdge, NodeRuntimeState, WorkflowDefinition } from '../../types/workflow';
import { ChatMessage } from './ChatMessage';
import { WorkflowCanvas } from '../workflow/WorkflowCanvas';
import { ExecutionInspector } from '../execution/ExecutionInspector';

interface ChatWorkspaceProps {
  messages: ChatMessageItem[];
  documents: DocumentRecord[];
  selectedDocumentIds: string[];
  onToggleDocument: (docId: string) => void;
  knowledgeBases: KnowledgeBase[];
  selectedKbId: string;
  onSelectKb: (kbId: string) => void;
  isStreaming: boolean;
  onSend: (question: string) => void;
  onStop: () => void;
  onRetry: (question: string) => void;
  onClear: () => void;
  onGoDocuments: () => void;
  onOpenCitation: (citation: CitationItem) => void;
  onInspectTrace: (msg: ChatMessageItem) => void;
  onCopy: (text: string) => void;
  // Live workflow state
  definition: WorkflowDefinition | null;
  executionId: string | null;
  execStatus: string;
  nodeStates: Record<string, NodeRuntimeState>;
  activeEdges: ActiveEdge[];
  events: ExecutionEvent[];
  metrics: ExecutionMetrics | null;
  validation: ValidationState | null;
  queryTransformations: QueryTransformation[];
  originalQuery: string;
  execError: string | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  messages,
  documents,
  selectedDocumentIds,
  onToggleDocument,
  knowledgeBases,
  selectedKbId,
  onSelectKb,
  isStreaming,
  onSend,
  onStop,
  onRetry,
  onClear,
  onGoDocuments,
  onOpenCitation,
  onInspectTrace,
  onCopy,
  definition,
  executionId,
  execStatus,
  nodeStates,
  activeEdges,
  events,
  metrics,
  validation,
  queryTransformations,
  originalQuery,
  execError,
  selectedNodeId,
  onSelectNode,
}) => {
  const [input, setInput] = useState('');
  const [showGraph, setShowGraph] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [mobileTab, setMobileTab] = useState<'chat' | 'graph' | 'trace'>('chat');
  const endRef = useRef<HTMLDivElement>(null);

  const readyDocs = documents.filter((d) => d.status === 'READY');

  const submit = () => {
    const q = input.trim();
    if (!q || isStreaming) return;
    setInput('');
    onSend(q);
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Sub-toolbar for Chat Workspace */}
      <div className="h-10 shrink-0 bg-surface border-b border-border px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-wider text-text-muted shrink-0">
            Scope
          </span>
          <select
            value={selectedKbId}
            onChange={(e) => onSelectKb(e.target.value)}
            className="bg-surface-2 border border-border rounded px-2 py-0.5 text-[11px] text-text focus:outline-none focus:border-accent/60 max-w-[140px] truncate"
          >
            {knowledgeBases.map((kb) => (
              <option key={kb.id} value={kb.id}>
                {kb.name}
              </option>
            ))}
          </select>

          <div className="hidden md:flex items-center gap-1 overflow-x-auto max-w-[380px]">
            {readyDocs.slice(0, 4).map((doc) => {
              const active = selectedDocumentIds.includes(doc.id);
              return (
                <button
                  key={doc.id}
                  onClick={() => onToggleDocument(doc.id)}
                  className={clsx(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap transition-colors',
                    active
                      ? 'border-accent/50 bg-accent-dim text-accent'
                      : 'border-border bg-surface-2 text-text-muted hover:text-text',
                  )}
                  title={`${doc.filename} (${doc.pages}p / ${doc.chunks} chunks)`}
                >
                  <FileText className="w-2.5 h-2.5" />
                  <span className="max-w-[110px] truncate">{doc.filename}</span>
                </button>
              );
            })}
            {readyDocs.length === 0 && (
              <button
                onClick={onGoDocuments}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-dashed border-border-strong text-[10px] font-mono text-text-muted hover:text-accent hover:border-accent/50"
              >
                <Upload className="w-2.5 h-2.5" /> Upload PDF / DOCX / TXT
              </button>
            )}
          </div>
        </div>

        {/* Mobile view tabs */}
        <div className="flex xl:hidden items-center gap-1">
          {(['chat', 'graph', 'trace'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setMobileTab(t)}
              className={clsx(
                'px-2 py-0.5 rounded text-[10px] font-mono uppercase',
                mobileTab === t ? 'bg-accent-dim text-accent border border-accent/30' : 'text-text-muted',
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Desktop panel toggles */}
        <div className="hidden xl:flex items-center gap-1.5">
          <button
            onClick={() => setShowGraph((v) => !v)}
            className={clsx(
              'inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono transition-colors',
              showGraph
                ? 'border-accent/40 bg-accent-dim text-accent'
                : 'border-border text-text-muted hover:text-text',
            )}
          >
            <GitBranch className="w-3 h-3" /> Graph
          </button>
          <button
            onClick={() => setShowInspector((v) => !v)}
            className={clsx(
              'inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono transition-colors',
              showInspector
                ? 'border-accent/40 bg-accent-dim text-accent'
                : 'border-border text-text-muted hover:text-text',
            )}
          >
            {showInspector ? <PanelRightClose className="w-3 h-3" /> : <PanelRightOpen className="w-3 h-3" />}
            Inspector
          </button>
          {messages.length > 0 && (
            <button
              onClick={onClear}
              title="Clear conversation"
              className="p-1 rounded border border-border text-text-muted hover:text-error hover:border-error/40 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Main split workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left/Center column: Chat (+ optional embedded Live Graph below) */}
        <div
          className={clsx(
            'flex-1 flex flex-col min-w-0 min-h-0',
            mobileTab !== 'chat' && 'hidden xl:flex',
          )}
        >
          {/* Embedded live graph strip above chat when enabled */}
          {showGraph && (
            <div className="hidden xl:block h-[290px] shrink-0 border-b border-border bg-bg relative">
              <div className="absolute top-2.5 left-3 z-10 flex items-center gap-2 px-2 py-1 rounded bg-surface/90 border border-border text-[10px] font-mono text-text-muted">
                <span
                  className={clsx(
                    'w-1.5 h-1.5 rounded-full',
                    execStatus === 'RUNNING'
                      ? 'bg-accent dm-dot-running'
                      : execStatus === 'COMPLETED'
                        ? 'bg-success'
                        : execStatus === 'FAILED'
                          ? 'bg-error'
                          : 'bg-text-muted/50',
                  )}
                />
                <span>Live Self-RAG Execution Graph</span>
              </div>
              <WorkflowCanvas
                definition={definition}
                nodeStates={nodeStates}
                activeEdges={activeEdges}
                events={events}
                selectedNodeId={selectedNodeId}
                onSelectNode={onSelectNode}
                showMiniMap={false}
                compact
              />
            </div>
          )}

          {/* Chat messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
                <div className="w-10 h-10 rounded-lg border border-accent/35 bg-accent-dim flex items-center justify-center text-accent mb-3">
                  <BookOpen className="w-5 h-5" />
                </div>
                <h2 className="text-base font-semibold text-text">
                  Observe Self-RAG in real time
                </h2>
                <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
                  Ask a question about your uploaded documents. Watch query analysis, hybrid retrieval,
                  relevance grading, query rewrites, hallucination checks, and final validation stream live.
                </p>
                {readyDocs.length === 0 ? (
                  <button
                    onClick={onGoDocuments}
                    className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent/15 border border-accent/40 text-accent text-xs font-medium hover:bg-accent/20 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload your first document
                  </button>
                ) : (
                  <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                    {[
                      'Summarize the key findings in this document',
                      'What dates or deadlines are mentioned?',
                      'List the main policies or requirements',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => setInput(prompt)}
                        className="px-2.5 py-1 rounded-md border border-border bg-surface text-[11px] text-text-muted hover:text-text hover:border-border-strong transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  onOpenCitation={onOpenCitation}
                  onInspectTrace={onInspectTrace}
                  onCopy={onCopy}
                  onRetry={() => {
                    const idx = messages.findIndex((m) => m.id === msg.id);
                    const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user');
                    if (prevUser) onRetry(prevUser.content);
                  }}
                />
              ))
            )}
            <div ref={endRef} />
          </div>

          {/* Input composer */}
          <div className="shrink-0 border-t border-border bg-surface px-4 py-3">
            <div className="rounded-lg border border-border bg-surface-2 focus-within:border-accent/60 transition-colors p-2 flex items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                rows={1}
                placeholder={
                  readyDocs.length > 0
                    ? `Ask across ${selectedDocumentIds.length || readyDocs.length} document(s)... (Enter to send, Shift+Enter newline)`
                    : 'Ask a question or upload a document first...'
                }
                className="flex-1 bg-transparent text-[13px] text-text placeholder:text-text-muted focus:outline-none resize-none max-h-32 py-1 px-1"
              />

              {isStreaming ? (
                <button
                  onClick={onStop}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-error/15 border border-error/40 text-error text-xs font-medium hover:bg-error/25 transition-colors shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" /> Stop
                </button>
              ) : (
                <button
                  onClick={submit}
                  disabled={!input.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-[#0B0D10] text-xs font-semibold hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity shrink-0"
                >
                  <Send className="w-3.5 h-3.5" /> Send
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-text-muted">
              <span>
                {selectedDocumentIds.length > 0
                  ? `${selectedDocumentIds.length} document(s) explicitly selected`
                  : `Using all indexed documents in current scope (${readyDocs.length})`}
              </span>
              <span>SSE live streaming · Zero synthetic events</span>
            </div>
          </div>
        </div>

        {/* Mobile/Tablet full-tab Graph */}
        {mobileTab === 'graph' && (
          <div className="flex-1 xl:hidden min-h-0">
            <WorkflowCanvas
              definition={definition}
              nodeStates={nodeStates}
              activeEdges={activeEdges}
              events={events}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              showMiniMap={false}
            />
          </div>
        )}

        {/* Right-side Execution Inspector */}
        {showInspector && (
          <div
            className={clsx(
              'w-full xl:w-[330px] shrink-0 min-h-0',
              mobileTab !== 'trace' && 'hidden xl:block',
            )}
          >
            <ExecutionInspector
              executionId={executionId}
              status={execStatus}
              events={events}
              metrics={metrics}
              validation={validation}
              queryTransformations={queryTransformations}
              originalQuery={originalQuery}
              error={execError}
              onSelectNode={onSelectNode}
            />
          </div>
        )}
      </div>
    </div>
  );
};
