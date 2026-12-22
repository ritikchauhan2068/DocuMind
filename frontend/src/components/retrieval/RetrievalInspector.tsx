import React, { useState } from 'react';
import {
  CheckCircle2,
  Database,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { KnowledgeBase } from '../../types/documents';
import type { ExecutionTrace, RetrievalChunk } from '../../types/execution';

interface RetrievalInspectorProps {
  trace: ExecutionTrace | null;
  knowledgeBases: KnowledgeBase[];
  onCreateKb: (name: string, description: string) => Promise<void>;
  onDeleteKb: (id: string) => Promise<void>;
}

type StageTab = 'dense' | 'keyword' | 'hybrid' | 'reranked' | 'final_context';

const STAGE_TABS: Array<{ id: StageTab; label: string }> = [
  { id: 'dense', label: 'Dense Search' },
  { id: 'keyword', label: 'Keyword Search' },
  { id: 'hybrid', label: 'Hybrid Search' },
  { id: 'reranked', label: 'Reranked Results' },
  { id: 'final_context', label: 'Final Context' },
];

export const RetrievalInspector: React.FC<RetrievalInspectorProps> = ({
  trace,
  knowledgeBases,
  onCreateKb,
  onDeleteKb,
}) => {
  const [activeTab, setActiveTab] = useState<StageTab>('hybrid');
  const [selectedChunk, setSelectedChunk] = useState<RetrievalChunk | null>(null);
  const [kbName, setKbName] = useState('');
  const [kbDesc, setKbDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const chunks: RetrievalChunk[] = trace?.retrieval_stages?.[activeTab] || [];

  const handleCreateKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbName.trim()) return;
    setCreating(true);
    try {
      await onCreateKb(kbName.trim(), kbDesc.trim());
      setKbName('');
      setKbDesc('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-lg font-semibold text-text">Knowledge Base & Retrieval Inspector</h1>
        <p className="text-xs text-text-muted mt-0.5">
          Manage knowledge base collections and inspect dense, keyword, hybrid RRF, and reranked retrieval evidence.
        </p>
      </div>

      {/* Knowledge Base cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-mono uppercase tracking-wider text-text-muted">
            Knowledge Bases
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {knowledgeBases.map((kb) => (
            <div
              key={kb.id}
              className="rounded-lg border border-border bg-surface p-3.5 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Database className="w-4 h-4 text-accent shrink-0" />
                    <span className="text-sm font-semibold text-text truncate">{kb.name}</span>
                  </div>
                  {kb.id !== 'default' && (
                    <button
                      onClick={() => void onDeleteKb(kb.id)}
                      className="text-text-muted hover:text-error"
                      title="Delete knowledge base"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {kb.description && (
                  <p className="text-[11px] text-text-muted mt-1 line-clamp-2">{kb.description}</p>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-text-muted pt-2 border-t border-border/60">
                <span>{kb.document_count} docs</span>
                <span>{kb.chunk_count} chunks</span>
              </div>
            </div>
          ))}

          {/* Create KB form */}
          <form
            onSubmit={handleCreateKb}
            className="rounded-lg border border-dashed border-border-strong bg-surface/60 p-3.5 space-y-2"
          >
            <div className="text-[11px] font-mono uppercase text-text-muted flex items-center gap-1">
              <Plus className="w-3 h-3" /> New Knowledge Base
            </div>
            <input
              value={kbName}
              onChange={(e) => setKbName(e.target.value)}
              placeholder="Collection name"
              className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-accent/60"
            />
            <input
              value={kbDesc}
              onChange={(e) => setKbDesc(e.target.value)}
              placeholder="Optional description"
              className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-accent/60"
            />
            <button
              type="submit"
              disabled={!kbName.trim() || creating}
              className="w-full py-1.5 rounded bg-accent/15 border border-accent/40 text-accent text-xs font-medium hover:bg-accent/20 disabled:opacity-40"
            >
              {creating ? 'Creating...' : 'Create'}
            </button>
          </form>
        </div>
      </section>

      {/* Retrieval Stage Inspector */}
      <section className="rounded-xl border border-border bg-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-text flex items-center gap-2">
              <Search className="w-4 h-4 text-accent" /> Retrieval Stage Inspector
            </h2>
            {trace ? (
              <p className="text-[11px] font-mono text-text-muted mt-0.5">
                Query: &quot;{trace.question}&quot; · Exec: {trace.execution_id}
              </p>
            ) : (
              <p className="text-[11px] text-text-muted mt-0.5">
                Run a query in Chat or select an execution from History to inspect retrieval evidence.
              </p>
            )}
          </div>

          {trace && trace.query_transformations.length > 0 && (
            <div className="px-2.5 py-1 rounded border border-warning/35 bg-warning/10 text-[10px] font-mono text-warning">
              Search Query: {trace.query_transformations[trace.query_transformations.length - 1].rewritten}
            </div>
          )}
        </div>

        {/* Tabs */}
        <div className="px-3 pt-2 border-b border-border flex items-center gap-1 overflow-x-auto bg-surface-2/40">
          {STAGE_TABS.map((tab) => {
            const count = trace?.retrieval_stages?.[tab.id]?.length ?? 0;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={clsx(
                  'px-3 py-2 text-xs font-medium border-b-2 whitespace-nowrap transition-colors flex items-center gap-1.5',
                  active
                    ? 'border-accent text-accent'
                    : 'border-transparent text-text-muted hover:text-text',
                )}
              >
                {tab.label}
                <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-surface-3 text-text-muted">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Chunk cards */}
        <div className="p-4">
          {!trace ? (
            <div className="py-10 text-center text-xs text-text-muted">
              No retrieval trace loaded yet. Ask a question in Chat to inspect real dense, keyword, and hybrid search results.
            </div>
          ) : chunks.length === 0 ? (
            <div className="py-10 text-center text-xs text-text-muted">
              No chunks recorded for {activeTab.replace('_', ' ')} stage.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {chunks.map((chunk, idx) => {
                const isRejected = chunk.status === 'rejected' || chunk.relevance_grade === 'IRRELEVANT';
                const isAccepted = chunk.status === 'accepted' || chunk.relevance_grade === 'RELEVANT';
                return (
                  <button
                    key={`${chunk.chunk_id}-${idx}`}
                    onClick={() => setSelectedChunk(chunk)}
                    className={clsx(
                      'text-left rounded-lg border p-3.5 transition-colors hover:border-accent/50',
                      isRejected
                        ? 'border-error/30 bg-error/5 opacity-80'
                        : isAccepted
                          ? 'border-success/35 bg-bg/50'
                          : 'border-border bg-bg/50',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-text truncate">
                          {chunk.document_name} · Page {chunk.page}
                        </div>
                        <div className="text-[10px] font-mono text-text-muted mt-0.5">
                          {chunk.retrieval_method.toUpperCase()} · ID: {chunk.chunk_id?.slice(0, 14)}
                        </div>
                      </div>
                      {chunk.relevance_grade && (
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono shrink-0',
                            isRejected
                              ? 'border-error/40 bg-error/10 text-error'
                              : 'border-success/40 bg-success/10 text-success',
                          )}
                        >
                          {isRejected ? <XCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                          {chunk.relevance_grade}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-text-muted line-clamp-3 leading-relaxed mb-2.5">
                      {chunk.text}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-muted">
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                        Dense {chunk.dense_score.toFixed(3)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                        BM25 {chunk.keyword_score.toFixed(3)}
                      </span>
                      {chunk.rrf_score > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                          RRF {chunk.rrf_score.toFixed(4)}
                        </span>
                      )}
                      {chunk.rerank_score != null && (
                        <span className="px-1.5 py-0.5 rounded bg-accent-dim border border-accent/30 text-accent">
                          Rerank {chunk.rerank_score.toFixed(3)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Chunk detail modal */}
      {selectedChunk && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/70" onClick={() => setSelectedChunk(null)} />
          <div className="relative w-full max-w-2xl max-h-[80vh] rounded-xl border border-border-strong bg-surface shadow-2xl flex flex-col overflow-hidden">
            <div className="h-12 px-4 border-b border-border flex items-center justify-between gap-2 shrink-0">
              <div className="text-sm font-semibold text-text truncate">
                {selectedChunk.document_name} — Page {selectedChunk.page}
              </div>
              <button
                onClick={() => setSelectedChunk(null)}
                className="p-1 text-text-muted hover:text-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {selectedChunk.relevance_reason && (
                <div className="rounded border border-border bg-surface-2 p-2.5 text-text-muted">
                  <span className="font-mono text-[10px] uppercase text-accent mr-1.5">Grade Reason:</span>
                  {selectedChunk.relevance_reason}
                </div>
              )}
              <div className="rounded border border-border bg-bg p-3.5 whitespace-pre-wrap text-text leading-relaxed">
                {selectedChunk.text}
              </div>
              <pre className="rounded border border-border bg-bg p-3 font-mono text-[10px] text-text-muted overflow-x-auto">
                {JSON.stringify(
                  {
                    chunk_id: selectedChunk.chunk_id,
                    document_id: selectedChunk.document_id,
                    page: selectedChunk.page,
                    method: selectedChunk.retrieval_method,
                    dense_score: selectedChunk.dense_score,
                    keyword_score: selectedChunk.keyword_score,
                    rrf_score: selectedChunk.rrf_score,
                    rerank_score: selectedChunk.rerank_score,
                    relevance_grade: selectedChunk.relevance_grade,
                    status: selectedChunk.status,
                  },
                  null,
                  2,
                )}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
