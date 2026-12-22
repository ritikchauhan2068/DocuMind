import type {
  DocumentRecord,
  DocumentTextResponse,
  EvalDataset,
  EvalItem,
  EvalRun,
  HealthResponse,
  KnowledgeBase,
  OverviewResponse,
  PlatformSettings,
  ResourceAnalyticsResponse,
  SystemSnapshot,
} from '../types/documents';
import type {
  ComparisonResponse,
  ExecutionSummary,
  ExecutionTrace,
} from '../types/execution';
import type { WorkflowDefinition } from '../types/workflow';

export const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ??
  (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text || 'Invalid server response' };
  }
  if (!res.ok) {
    const detail =
      (data as { detail?: string; message?: string })?.detail ||
      (data as { message?: string })?.message ||
      `Request failed (${res.status})`;
    throw new Error(detail);
  }
  return data as T;
}

export const api = {
  health: () => request<HealthResponse>('/health'),
  overview: () => request<OverviewResponse>('/overview'),
  workflowDefinition: () => request<WorkflowDefinition>('/workflow/definition'),

  // Settings
  getSettings: () => request<PlatformSettings>('/settings'),
  updateSettings: (patch: Partial<PlatformSettings>) =>
    request<PlatformSettings>('/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  // Documents
  listDocuments: (kbId?: string) =>
    request<{ documents: DocumentRecord[] }>(
      kbId ? `/documents?knowledge_base_id=${encodeURIComponent(kbId)}` : '/documents',
    ),
  uploadDocument: (file: File, knowledgeBaseId = 'default'): Promise<DocumentRecord> => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('knowledge_base_id', knowledgeBaseId);
    return request<DocumentRecord>('/documents/upload', {
      method: 'POST',
      body: fd,
    });
  },
  getDocumentText: (documentId: string) =>
    request<DocumentTextResponse>(`/documents/${encodeURIComponent(documentId)}/text`),
  getDocumentChunks: (documentId: string) =>
    request<{ document_id: string; chunks: Array<Record<string, unknown>>; count: number }>(
      `/documents/${encodeURIComponent(documentId)}/chunks`,
    ),
  deleteDocument: (documentId: string) =>
    request<{ deleted: boolean; removed_chunks: number }>(
      `/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' },
    ),

  // Knowledge Bases
  listKnowledgeBases: () => request<{ knowledge_bases: KnowledgeBase[] }>('/knowledge-bases'),
  createKnowledgeBase: (name: string, description: string) =>
    request<KnowledgeBase>('/knowledge-bases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description }),
    }),
  deleteKnowledgeBase: (id: string) =>
    request<{ deleted: boolean }>(`/knowledge-bases/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Chat sessions
  createSession: (documentId = '') =>
    request<{ session_id: string; document_id: string }>('/chat/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document_id: documentId }),
    }),

  // Executions
  listExecutions: (sessionId?: string, limit = 50) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (sessionId) q.set('session_id', sessionId);
    return request<{ executions: ExecutionSummary[] }>(`/executions?${q.toString()}`);
  },
  getExecution: (executionId: string) =>
    request<ExecutionTrace>(`/executions/${encodeURIComponent(executionId)}`),
  deleteExecution: (executionId: string) =>
    request<{ deleted: boolean }>(`/executions/${encodeURIComponent(executionId)}`, {
      method: 'DELETE',
    }),
  cancelExecution: (executionId: string) =>
    request<{ execution_id: string; cancelled: boolean }>(
      `/executions/${encodeURIComponent(executionId)}/cancel`,
      { method: 'POST' },
    ),

  // Comparison
  compareRAG: (question: string, documentIds?: string[]) =>
    request<ComparisonResponse>('/workflow/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, document_ids: documentIds }),
    }),

  // Evaluations
  listDatasets: () => request<{ datasets: EvalDataset[] }>('/evaluations/datasets'),
  createDataset: (payload: {
    name: string;
    description: string;
    document_ids: string[];
    items: EvalItem[];
  }) =>
    request<EvalDataset>('/evaluations/datasets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteDataset: (id: string) =>
    request<{ deleted: boolean }>(`/evaluations/datasets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listEvalRuns: () => request<{ runs: EvalRun[] }>('/evaluations/runs'),
  runEvaluation: (datasetId: string) =>
    request<EvalRun>('/evaluations/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataset_id: datasetId }),
    }),

  // Resource Intelligence
  resourceAnalytics: (range = '7d', startDate?: string, endDate?: string) => {
    const q = new URLSearchParams({ range });
    if (startDate) q.set('start_date', startDate);
    if (endDate) q.set('end_date', endDate);
    return request<ResourceAnalyticsResponse>(`/resources/analytics?${q.toString()}`);
  },
  currentResources: () => request<SystemSnapshot>('/resources/current'),
};
