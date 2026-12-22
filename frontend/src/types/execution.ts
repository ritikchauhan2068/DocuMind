import type { ActiveEdge, NodeRuntimeState } from './workflow';

export type ExecutionEventType =
  | 'execution_started'
  | 'node_started'
  | 'node_completed'
  | 'node_skipped'
  | 'node_failed'
  | 'retrieval_completed'
  | 'document_graded'
  | 'query_rewritten'
  | 'answer_generated'
  | 'answer_token'
  | 'hallucination_check_completed'
  | 'answer_validation_completed'
  | 'execution_completed'
  | 'execution_failed'
  | 'trace_snapshot';

export interface ExecutionEvent {
  execution_id: string;
  event_type: ExecutionEventType;
  node: string | null;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

export interface RetrievalChunk {
  chunk_id: string;
  document_id: string;
  document_name: string;
  page: number;
  text: string;
  dense_score: number;
  keyword_score: number;
  rrf_score: number;
  normalized_rrf: number;
  rerank_score: number | null;
  score: number;
  retrieval_method: 'dense' | 'keyword' | 'hybrid' | string;
  dense_rank: number | null;
  keyword_rank: number | null;
  hybrid_rank: number | null;
  relevance_grade: 'RELEVANT' | 'IRRELEVANT' | string | null;
  relevance_reason: string | null;
  status: 'accepted' | 'rejected' | 'candidate' | string;
}

export interface RetrievalStages {
  dense: RetrievalChunk[];
  keyword: RetrievalChunk[];
  hybrid: RetrievalChunk[];
  reranked: RetrievalChunk[];
  final_context: RetrievalChunk[];
}

export interface QueryTransformation {
  stage: string;
  original: string;
  rewritten: string;
  reason: string;
  attempt: number;
}

export interface CitationItem {
  id: string;
  chunk_id?: string;
  document_id: string;
  document_name: string;
  page: number;
  score: number;
  excerpt: string;
  text: string;
}

export interface ValidationState {
  retrieval_relevance: string | null;
  hallucination_check: {
    status: string;
    faithfulness_score: number;
    unsupported_claims: string[];
    summary: string;
  } | null;
  answer_relevance: {
    status: string;
    score: number;
    reason: string;
  } | null;
  final_status: string;
}

export interface ExecutionMetrics {
  total_nodes_executed: number;
  total_execution_ms: number;
  retrieval_latency_ms: number;
  generation_latency_ms: number;
  retrieval_attempts: number;
  rewrite_count: number;
  corrective_retrieval_count: number;
  revision_count: number;
  retrieved_chunk_count: number;
  accepted_chunk_count: number;
  rejected_chunk_count: number;
  unsupported_claim_count: number;
  token_usage: TokenUsage;
}

export type AnswerMode =
  | 'document_grounded'
  | 'general_no_retrieval'
  | 'incomplete_evidence'
  | 'abstained';

export interface ExecutionTrace {
  execution_id: string;
  session_id: string;
  mode: string;
  response_mode?: 'CACHE HIT' | 'LIVE GENERATION' | 'CONVERSATIONAL MODE' | string;
  cache_hit?: boolean;
  question: string;
  document_ids: string[];
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | string;
  answer: string;
  answer_mode: AnswerMode;
  sources: Array<{ page: number; document_id?: string; document_name?: string; score: number }>;
  citations: CitationItem[];
  model: string;
  embedding_model: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number;
  metrics: ExecutionMetrics;
  validation: ValidationState;
  query_transformations: QueryTransformation[];
  retrieval_stages: RetrievalStages;
  accepted_chunks: RetrievalChunk[];
  rejected_chunks: RetrievalChunk[];
  node_states: Record<string, NodeRuntimeState>;
  active_edges: ActiveEdge[];
  events: ExecutionEvent[];
  error: string | null;
}

export interface ExecutionSummary {
  execution_id: string;
  session_id: string;
  question: string;
  document_ids: string[];
  mode: string;
  status: string;
  answer_mode: AnswerMode;
  model: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number;
  metrics: ExecutionMetrics;
  validation: ValidationState;
  error: string | null;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  executionId?: string;
  answerMode?: AnswerMode;
  responseMode?: string;
  cacheHit?: boolean;
  citations?: CitationItem[];
  sources?: Array<{ page: number; document_id?: string; document_name?: string; score: number }>;
  trace?: ExecutionTrace | null;
  error?: string | null;
  status?: 'streaming' | 'done' | 'error' | 'cancelled';
}

export interface NaiveRAGResult {
  mode: 'naive_rag';
  question: string;
  answer: string;
  model?: string;
  retrieval_attempts: number;
  retrieved_chunk_count: number;
  accepted_chunk_count: number;
  rejected_chunk_count: number;
  unsupported_claim_count: number | null;
  grounding_verified: boolean;
  retrieval_latency_ms: number;
  generation_latency_ms: number;
  total_latency_ms: number;
  token_usage: TokenUsage;
  sources?: Array<{ page: number; score: number }>;
  error?: string;
}

export interface ComparisonResponse {
  question: string;
  self_rag: ExecutionTrace;
  naive_rag: NaiveRAGResult;
}
