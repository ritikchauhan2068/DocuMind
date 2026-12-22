import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar, type NavRoute } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { CommandPalette } from './components/common/CommandPalette';
import { ToastContainer, type ToastMessage } from './components/common/Toast';
import { ChatWorkspace } from './components/chat/ChatWorkspace';
import {
  DocumentLibrary,
  DocumentPreviewModal,
} from './components/documents/DocumentLibrary';
import { RetrievalInspector } from './components/retrieval/RetrievalInspector';
import { WorkflowExplorer } from './components/workflow/WorkflowExplorer';
import { NodeInspector } from './components/workflow/NodeInspector';
import { OverviewPage } from './components/pages/OverviewPage';
import { ExecutionHistoryPage } from './components/pages/ExecutionHistoryPage';
import { EvaluationDashboard } from './components/evaluation/EvaluationDashboard';
import { ResourceIntelligencePage } from './components/pages/ResourceIntelligencePage';
import { SettingsPage } from './components/pages/SettingsPage';
import { api } from './services/api';
import { streamSelfRAGExecution } from './services/executionStream';
import type {
  DocumentPage,
  DocumentRecord,
  EvalDataset,
  EvalRun,
  KnowledgeBase,
  OverviewResponse,
  PlatformSettings,
} from './types/documents';
import type {
  ChatMessageItem,
  CitationItem,
  ExecutionEvent,
  ExecutionMetrics,
  ExecutionSummary,
  ExecutionTrace,
  QueryTransformation,
  ValidationState,
} from './types/execution';
import type { ActiveEdge, NodeRuntimeState, WorkflowDefinition } from './types/workflow';

const EMPTY_METRICS: ExecutionMetrics = {
  total_nodes_executed: 0,
  total_execution_ms: 0,
  retrieval_latency_ms: 0,
  generation_latency_ms: 0,
  retrieval_attempts: 0,
  rewrite_count: 0,
  corrective_retrieval_count: 0,
  revision_count: 0,
  retrieved_chunk_count: 0,
  accepted_chunk_count: 0,
  rejected_chunk_count: 0,
  unsupported_claim_count: 0,
  token_usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
};

const EMPTY_VALIDATION: ValidationState = {
  retrieval_relevance: null,
  hallucination_check: null,
  answer_relevance: null,
  final_status: 'PENDING',
};

export const App: React.FC = () => {
  const [route, setRoute] = useState<NavRoute>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Backend status & metadata
  const [backendConnected, setBackendConnected] = useState(false);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([
    {
      id: 'default',
      name: 'Default Workspace',
      description: 'Primary document intelligence knowledge base.',
      created_at: new Date().toISOString(),
      document_count: 0,
      chunk_count: 0,
    },
  ]);
  const [selectedKbId, setSelectedKbId] = useState('default');
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [uploadingStatus, setUploadingStatus] = useState<Record<string, string>>({});

  // History & Evaluation
  const [executions, setExecutions] = useState<ExecutionSummary[]>([]);
  const [datasets, setDatasets] = useState<EvalDataset[]>([]);
  const [evalRuns, setEvalRuns] = useState<EvalRun[]>([]);

  // Chat & Session
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const activeExecIdRef = useRef<string | null>(null);

  // Live execution state driving WorkflowCanvas & ExecutionInspector
  const [execId, setExecId] = useState<string | null>(null);
  const [execStatus, setExecStatus] = useState<string>('IDLE');
  const [nodeStates, setNodeStates] = useState<Record<string, NodeRuntimeState>>({});
  const [activeEdges, setActiveEdges] = useState<ActiveEdge[]>([]);
  const [events, setEvents] = useState<ExecutionEvent[]>([]);
  const [metrics, setMetrics] = useState<ExecutionMetrics | null>(null);
  const [validation, setValidation] = useState<ValidationState | null>(null);
  const [queryTransformations, setQueryTransformations] = useState<QueryTransformation[]>([]);
  const [originalQuery, setOriginalQuery] = useState('');
  const [execError, setExecError] = useState<string | null>(null);
  const [activeTrace, setActiveTrace] = useState<ExecutionTrace | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Document preview modal
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    filename: string;
    pages: DocumentPage[];
    loading: boolean;
    highlightPage: number | null;
    highlightExcerpt: string | null;
  }>({
    open: false,
    filename: '',
    pages: [],
    loading: false,
    highlightPage: null,
    highlightExcerpt: null,
  });

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback(
    (title: string, tone: ToastMessage['tone'] = 'info', description?: string) => {
      setToasts((prev) => [
        ...prev.slice(-3),
        { id: `${Date.now()}-${Math.random()}`, title, tone, description },
      ]);
    },
    [],
  );

  // Theme application
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
  }, [theme]);

  // Global keyboard shortcut (Ctrl/Cmd+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, def, cfg, docs, kbs, execs, ov, ds, runs] = await Promise.all([
        api.health(),
        api.workflowDefinition(),
        api.getSettings(),
        api.listDocuments(),
        api.listKnowledgeBases(),
        api.listExecutions(),
        api.overview(),
        api.listDatasets(),
        api.listEvalRuns(),
      ]);
      setBackendConnected(h.status === 'ok');
      setApiKeyConfigured(Boolean(h.api_key_configured));
      setDefinition(def);
      setSettings(cfg);
      setDocuments(docs.documents || []);
      if (kbs.knowledge_bases?.length) setKnowledgeBases(kbs.knowledge_bases);
      setExecutions(execs.executions || []);
      setOverview(ov);
      setDatasets(ds.datasets || []);
      setEvalRuns(runs.runs || []);
    } catch {
      setBackendConnected(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      api
        .health()
        .then((h) => {
          setBackendConnected(h.status === 'ok');
          setApiKeyConfigured(Boolean(h.api_key_configured));
        })
        .catch(() => setBackendConnected(false));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshAll]);

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionId) return sessionId;
    const created = await api.createSession(selectedDocumentIds[0] || '');
    setSessionId(created.session_id);
    return created.session_id;
  }, [sessionId, selectedDocumentIds]);

  const applyTraceToInspector = useCallback((trace: ExecutionTrace) => {
    setActiveTrace(trace);
    setExecId(trace.execution_id);
    setExecStatus(trace.status);
    setNodeStates(trace.node_states || {});
    setActiveEdges(trace.active_edges || []);
    setEvents(trace.events || []);
    setMetrics(trace.metrics || null);
    setValidation(trace.validation || null);
    setQueryTransformations(trace.query_transformations || []);
    setOriginalQuery(trace.question || '');
    setExecError(trace.error || null);
  }, []);

  const handleLoadExecution = useCallback(
    async (executionId: string) => {
      try {
        const trace = await api.getExecution(executionId);
        applyTraceToInspector(trace);
      } catch (err) {
        pushToast('Failed to load trace', 'error', err instanceof Error ? err.message : undefined);
      }
    },
    [applyTraceToInspector, pushToast],
  );

  // Send question with real SSE streaming from backend
  const handleSend = useCallback(
    async (question: string) => {
      if (isStreaming) return;
      let sid: string;
      try {
        sid = await ensureSession();
      } catch (err) {
        pushToast(
          'Backend unavailable',
          'error',
          err instanceof Error ? err.message : 'Could not create chat session.',
        );
        return;
      }

      const userMsgId = `u_${Date.now()}`;
      const assistantMsgId = `a_${Date.now()}`;
      const now = new Date().toISOString();

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', content: question, timestamp: now },
        { id: assistantMsgId, role: 'assistant', content: '', timestamp: now, status: 'streaming' },
      ]);

      // Reset live graph & inspector state for this execution
      setIsStreaming(true);
      setExecId(null);
      setExecStatus('RUNNING');
      setNodeStates({});
      setActiveEdges([]);
      setEvents([]);
      setMetrics({ ...EMPTY_METRICS });
      setValidation({ ...EMPTY_VALIDATION });
      setQueryTransformations([]);
      setOriginalQuery(question);
      setExecError(null);
      setActiveTrace(null);

      const controller = new AbortController();
      abortRef.current = controller;
      const executedSet = new Set<string>();

      await streamSelfRAGExecution({
        sessionId: sid,
        question,
        documentIds: selectedDocumentIds.length > 0 ? selectedDocumentIds : undefined,
        knowledgeBaseId: selectedDocumentIds.length === 0 ? selectedKbId : undefined,
        signal: controller.signal,
        onEvent: (evt) => {
          if (evt.event_type === 'trace_snapshot') {
            const trace = (evt.data as { trace?: ExecutionTrace })?.trace;
            if (trace) {
              applyTraceToInspector(trace);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: trace.answer || '',
                        executionId: trace.execution_id,
                        answerMode: trace.answer_mode,
                        responseMode: trace.response_mode,
                        cacheHit: trace.cache_hit,
                        citations: trace.citations,
                        sources: trace.sources,
                        trace,
                        error: trace.error,
                        status:
                          trace.status === 'FAILED'
                            ? 'error'
                            : trace.status === 'CANCELLED'
                              ? 'cancelled'
                              : 'done',
                      }
                    : m,
                ),
              );
            }
            return;
          }

          if (evt.execution_id) {
            activeExecIdRef.current = evt.execution_id;
            setExecId(evt.execution_id);
          }

          if (evt.event_type === 'answer_token') {
            const tok = String(evt.data.token || '');
            const isCache = Boolean(evt.data.cache_hit);
            if (tok) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: (m.content || '') + tok,
                        cacheHit: isCache,
                        responseMode: isCache ? 'CACHE HIT' : m.responseMode || 'LIVE GENERATION',
                      }
                    : m,
                ),
              );
            }
            return;
          }

          setEvents((prev) => [...prev, evt]);

          if (evt.event_type === 'node_started' && evt.node) {
            executedSet.add(evt.node);
            setNodeStates((prev) => ({
              ...prev,
              [evt.node!]: {
                node: evt.node!,
                execution_id: evt.execution_id,
                status: 'RUNNING',
                input_summary: (evt.data.input_summary as Record<string, unknown>) || null,
                output_summary: null,
                started_at: evt.timestamp,
                ended_at: null,
                duration_ms: null,
                model: prev[evt.node!]?.model || null,
                error: null,
                retry_count: Number(evt.data.retry_count ?? 0),
              },
            }));
            setMetrics((prev) => ({
              ...(prev || EMPTY_METRICS),
              total_nodes_executed: executedSet.size,
            }));
          } else if (evt.event_type === 'node_completed' && evt.node) {
            const st = String(evt.data.status || 'COMPLETED') as NodeRuntimeState['status'];
            setNodeStates((prev) => ({
              ...prev,
              [evt.node!]: {
                ...(prev[evt.node!] || {
                  node: evt.node!,
                  execution_id: evt.execution_id,
                  input_summary: null,
                  started_at: null,
                  error: null,
                  retry_count: 0,
                }),
                status: st,
                output_summary: (evt.data.output_summary as Record<string, unknown>) || null,
                ended_at: evt.timestamp,
                duration_ms: evt.data.duration_ms != null ? Number(evt.data.duration_ms) : null,
                model: evt.data.model ? String(evt.data.model) : prev[evt.node!]?.model || null,
                warning: evt.data.warning ? String(evt.data.warning) : null,
              },
            }));
            if (evt.data.next_node) {
              setActiveEdges((prev) => [
                ...prev,
                {
                  source: evt.node!,
                  target: String(evt.data.next_node),
                  label: evt.data.edge_label ? String(evt.data.edge_label) : undefined,
                  timestamp: evt.timestamp,
                },
              ]);
            }
          } else if (evt.event_type === 'node_skipped' && evt.node) {
            setNodeStates((prev) => ({
              ...prev,
              [evt.node!]: {
                node: evt.node!,
                execution_id: evt.execution_id,
                status: 'SKIPPED',
                input_summary: null,
                output_summary: { reason: evt.data.reason },
                started_at: null,
                ended_at: evt.timestamp,
                duration_ms: 0,
                model: null,
                error: null,
                reason: String(evt.data.reason || ''),
                retry_count: 0,
              },
            }));
          } else if (evt.event_type === 'node_failed' && evt.node) {
            setNodeStates((prev) => ({
              ...prev,
              [evt.node!]: {
                ...(prev[evt.node!] || {
                  node: evt.node!,
                  execution_id: evt.execution_id,
                  input_summary: null,
                  output_summary: null,
                  started_at: null,
                  retry_count: 0,
                }),
                status: 'FAILED',
                ended_at: evt.timestamp,
                duration_ms: evt.data.duration_ms != null ? Number(evt.data.duration_ms) : null,
                error: String(evt.data.error || 'Node failed'),
              },
            }));
          } else if (evt.event_type === 'retrieval_completed') {
            setMetrics((prev) => ({
              ...(prev || EMPTY_METRICS),
              retrieval_attempts: Number(evt.data.attempt ?? 1),
              retrieved_chunk_count: Number(evt.data.hybrid_count ?? 0),
              retrieval_latency_ms:
                (prev?.retrieval_latency_ms ?? 0) + Number(evt.data.retrieval_ms ?? 0),
            }));
          } else if (evt.event_type === 'query_rewritten') {
            setQueryTransformations((prev) => [
              ...prev,
              {
                stage: 'QUERY_REWRITER',
                original: String(evt.data.original_query || ''),
                rewritten: String(evt.data.rewritten_query || ''),
                reason: String(evt.data.reason || ''),
                attempt: Number(evt.data.attempt ?? 1),
              },
            ]);
            setMetrics((prev) => ({
              ...(prev || EMPTY_METRICS),
              rewrite_count: Number(evt.data.attempt ?? 1),
            }));
          } else if (evt.event_type === 'document_graded') {
            const isRel = evt.data.grade === 'RELEVANT';
            setMetrics((prev) => ({
              ...(prev || EMPTY_METRICS),
              accepted_chunk_count: (prev?.accepted_chunk_count ?? 0) + (isRel ? 1 : 0),
              rejected_chunk_count: (prev?.rejected_chunk_count ?? 0) + (isRel ? 0 : 1),
            }));
          } else if (evt.event_type === 'hallucination_check_completed') {
            setValidation((prev) => ({
              ...(prev || EMPTY_VALIDATION),
              hallucination_check: evt.data as unknown as ValidationState['hallucination_check'],
            }));
          } else if (evt.event_type === 'answer_validation_completed') {
            setValidation((prev) => ({
              ...(prev || EMPTY_VALIDATION),
              answer_relevance: evt.data as unknown as ValidationState['answer_relevance'],
            }));
          } else if (evt.event_type === 'execution_failed') {
            const errMsg = String(evt.data.error || 'Execution failed');
            setExecError(errMsg);
            setExecStatus(evt.data.cancelled ? 'CANCELLED' : 'FAILED');
          } else if (evt.event_type === 'execution_completed') {
            setExecStatus('COMPLETED');
          }
        },
        onError: (err) => {
          setExecStatus('FAILED');
          setExecError(err.message);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, error: err.message, status: 'error' } : m,
            ),
          );
          pushToast('Execution failed', 'error', err.message);
        },
        onClose: () => {
          setIsStreaming(false);
          abortRef.current = null;
          activeExecIdRef.current = null;
          void refreshAll();
        },
      });
    },
    [
      isStreaming,
      ensureSession,
      selectedDocumentIds,
      selectedKbId,
      applyTraceToInspector,
      pushToast,
      refreshAll,
    ],
  );

  const handleStop = useCallback(async () => {
    const eid = activeExecIdRef.current;
    if (eid) {
      api.cancelExecution(eid).catch(() => {});
    }
    abortRef.current?.abort();
    setIsStreaming(false);
    setExecStatus('CANCELLED');
    pushToast('Execution stopped', 'warning');
  }, [pushToast]);

  const handleClearChat = useCallback(() => {
    setMessages([]);
    setSessionId(null);
    setExecId(null);
    setExecStatus('IDLE');
    setNodeStates({});
    setActiveEdges([]);
    setEvents([]);
    setMetrics(null);
    setValidation(null);
    setQueryTransformations([]);
    setOriginalQuery('');
    setExecError(null);
    setActiveTrace(null);
  }, []);

  const handleUpload = useCallback(
    async (file: File, kbId: string) => {
      setUploadingStatus((prev) => ({ ...prev, [file.name]: 'UPLOADING & INDEXING' }));
      try {
        const res = await api.uploadDocument(file, kbId);
        pushToast('Document indexed', 'success', `${res.filename} (${res.pages}p · ${res.chunks} chunks)`);
        await refreshAll();
      } catch (err) {
        pushToast('Upload failed', 'error', err instanceof Error ? err.message : undefined);
        throw err;
      } finally {
        setUploadingStatus((prev) => {
          const next = { ...prev };
          delete next[file.name];
          return next;
        });
      }
    },
    [pushToast, refreshAll],
  );

  const handleDeleteDoc = useCallback(
    async (docId: string) => {
      try {
        await api.deleteDocument(docId);
        setSelectedDocumentIds((prev) => prev.filter((id) => id !== docId));
        pushToast('Document deleted', 'info');
        await refreshAll();
      } catch (err) {
        pushToast('Delete failed', 'error', err instanceof Error ? err.message : undefined);
      }
    },
    [pushToast, refreshAll],
  );

  const handlePreviewDoc = useCallback(
    async (doc: DocumentRecord, highlightPage?: number, highlightExcerpt?: string) => {
      setPreviewState({
        open: true,
        filename: doc.filename,
        pages: [],
        loading: true,
        highlightPage: highlightPage ?? null,
        highlightExcerpt: highlightExcerpt ?? null,
      });
      try {
        const res = await api.getDocumentText(doc.id);
        setPreviewState((prev) => ({
          ...prev,
          filename: res.filename || doc.filename,
          pages: res.pages,
          loading: false,
        }));
      } catch (err) {
        setPreviewState((prev) => ({ ...prev, loading: false }));
        pushToast('Could not load preview', 'error', err instanceof Error ? err.message : undefined);
      }
    },
    [pushToast],
  );

  const handleOpenCitation = useCallback(
    (cit: CitationItem) => {
      const doc = documents.find((d) => d.id === cit.document_id) || {
        id: cit.document_id,
        filename: cit.document_name,
        file_type: 'PDF',
        status: 'READY' as const,
        pages: 0,
        chunks: 0,
      };
      void handlePreviewDoc(doc, cit.page, cit.excerpt);
    },
    [documents, handlePreviewDoc],
  );

  const handleCopy = useCallback(
    (text: string) => {
      navigator.clipboard?.writeText(text).then(
        () => pushToast('Copied to clipboard', 'info'),
        () => {},
      );
    },
    [pushToast],
  );

  const selectedNodeDef =
    selectedNodeId && definition
      ? definition.nodes.find((n) => n.id === selectedNodeId) || null
      : null;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-bg text-text">
      <Sidebar
        active={route}
        onSelect={setRoute}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        docCount={documents.length}
        executionCount={executions.length}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <Header
          workspaceName={knowledgeBases.find((k) => k.id === selectedKbId)?.name || 'Default Workspace'}
          knowledgeBases={knowledgeBases}
          selectedKbId={selectedKbId}
          onSelectKb={setSelectedKbId}
          activeModel={settings?.llm_model || 'gemini-3.5-flash'}
          backendConnected={backendConnected}
          apiKeyConfigured={apiKeyConfigured}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onNavigateSettings={() => setRoute('settings')}
        />

        <main className="flex-1 min-h-0 overflow-hidden">
          {route === 'overview' && (
            <OverviewPage
              overview={overview}
              onNavigate={setRoute}
              onOpenExecution={(eid) => {
                void handleLoadExecution(eid);
                setRoute('workflow');
              }}
            />
          )}

          {route === 'chat' && (
            <ChatWorkspace
              messages={messages}
              documents={documents}
              selectedDocumentIds={selectedDocumentIds}
              onToggleDocument={(id) =>
                setSelectedDocumentIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                )
              }
              knowledgeBases={knowledgeBases}
              selectedKbId={selectedKbId}
              onSelectKb={setSelectedKbId}
              isStreaming={isStreaming}
              onSend={(q) => void handleSend(q)}
              onStop={() => void handleStop()}
              onRetry={(q) => void handleSend(q)}
              onClear={handleClearChat}
              onGoDocuments={() => setRoute('documents')}
              onOpenCitation={handleOpenCitation}
              onInspectTrace={(msg) => {
                if (msg.trace) {
                  applyTraceToInspector(msg.trace);
                  setRoute('workflow');
                }
              }}
              onCopy={handleCopy}
              definition={definition}
              executionId={execId}
              execStatus={execStatus}
              nodeStates={nodeStates}
              activeEdges={activeEdges}
              events={events}
              metrics={metrics}
              validation={validation}
              queryTransformations={queryTransformations}
              originalQuery={originalQuery}
              execError={execError}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          )}

          {route === 'documents' && (
            <DocumentLibrary
              documents={documents}
              knowledgeBases={knowledgeBases}
              selectedKbId={selectedKbId}
              onUpload={handleUpload}
              onDelete={handleDeleteDoc}
              onPreview={(doc) => handlePreviewDoc(doc)}
              uploadingStatus={uploadingStatus}
            />
          )}

          {route === 'knowledge' && (
            <RetrievalInspector
              trace={activeTrace}
              knowledgeBases={knowledgeBases}
              onCreateKb={async (name, desc) => {
                await api.createKnowledgeBase(name, desc);
                pushToast('Knowledge base created', 'success', name);
                await refreshAll();
              }}
              onDeleteKb={async (id) => {
                await api.deleteKnowledgeBase(id);
                if (selectedKbId === id) setSelectedKbId('default');
                pushToast('Knowledge base removed', 'info');
                await refreshAll();
              }}
            />
          )}

          {route === 'workflow' && (
            <WorkflowExplorer
              definition={definition}
              activeTrace={activeTrace}
              executions={executions}
              onLoadExecution={handleLoadExecution}
              onSelectNode={setSelectedNodeId}
              selectedNodeId={selectedNodeId}
              onRunComparison={async (q) => {
                const res = await api.compareRAG(
                  q,
                  selectedDocumentIds.length > 0 ? selectedDocumentIds : undefined,
                );
                await refreshAll();
                return res;
              }}
            />
          )}

          {route === 'history' && (
            <ExecutionHistoryPage
              executions={executions}
              onInspect={(eid) => {
                void handleLoadExecution(eid);
                setRoute('workflow');
              }}
              onDelete={async (eid) => {
                await api.deleteExecution(eid);
                pushToast('Trace deleted', 'info');
                await refreshAll();
              }}
            />
          )}

          {route === 'evaluation' && (
            <EvaluationDashboard
              documents={documents}
              datasets={datasets}
              runs={evalRuns}
              onCreateDataset={async (payload) => {
                await api.createDataset(payload);
                pushToast('Evaluation dataset created', 'success', payload.name);
                await refreshAll();
              }}
              onDeleteDataset={async (id) => {
                await api.deleteDataset(id);
                pushToast('Dataset deleted', 'info');
                await refreshAll();
              }}
              onRunEvaluation={async (id) => {
                const run = await api.runEvaluation(id);
                pushToast('Evaluation completed', 'success', `${run.item_count} questions tested`);
                await refreshAll();
                return run;
              }}
            />
          )}

          {route === 'resources' && <ResourceIntelligencePage />}

          {route === 'settings' && (
            <SettingsPage
              settings={settings}
              onSave={async (patch) => {
                const updated = await api.updateSettings(patch);
                setSettings(updated);
                pushToast('Settings updated', 'success');
                await refreshAll();
              }}
            />
          )}
        </main>
      </div>

      {/* Node Inspector Drawer */}
      <NodeInspector
        nodeDef={selectedNodeDef}
        runtime={selectedNodeId ? nodeStates[selectedNodeId] || null : null}
        onClose={() => setSelectedNodeId(null)}
        onCopy={handleCopy}
      />

      {/* Citation / Document Preview Modal */}
      <DocumentPreviewModal
        open={previewState.open}
        filename={previewState.filename}
        pages={previewState.pages}
        loading={previewState.loading}
        highlightPage={previewState.highlightPage}
        highlightExcerpt={previewState.highlightExcerpt}
        onClose={() => setPreviewState((p) => ({ ...p, open: false }))}
      />

      {/* Command Palette */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={setRoute}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onClearChat={handleClearChat}
      />

      {/* Toasts */}
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};
