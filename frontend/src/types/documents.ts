export type DocumentStatus =
  | 'UPLOADING'
  | 'PROCESSING'
  | 'CHUNKING'
  | 'EMBEDDING'
  | 'INDEXING'
  | 'READY'
  | 'FAILED';

export interface DocumentRecord {
  id: string;
  document_id?: string;
  filename: string;
  file_type: string;
  file_ext?: string;
  size_bytes?: number;
  status: DocumentStatus;
  pages: number;
  chunks: number;
  embedding_model?: string;
  knowledge_base_id?: string;
  uploaded_at?: string;
  updated_at?: string;
  error?: string | null;
}

export interface DocumentPage {
  page: number;
  text: string;
}

export interface DocumentTextResponse {
  document_id: string;
  filename: string;
  file_type: string;
  pages: DocumentPage[];
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  created_at: string;
  document_count: number;
  chunk_count: number;
}

export interface EmbeddingModelOption {
  id: string;
  dimension: number;
  label: string;
}

export interface EmbeddingProviderOption {
  label: string;
  models: EmbeddingModelOption[];
  default_model: string;
  default_dimension: number;
  env_hint: string;
}

export interface PlatformSettings {
  llm_provider: string;
  llm_model: string;
  embedding_provider: string;
  embedding_model: string;
  embedding_dimension: number;
  vector_db: string;
  top_k: number;
  dense_top_k: number;
  keyword_top_k: number;
  rerank_top_k: number;
  max_rewrites: number;
  max_revisions: number;
  max_corrective_retrievals: number;
  similarity_threshold: number;
  chunk_size: number;
  chunk_overlap: number;
  enable_hallucination_check: boolean;
  enable_answer_relevance_check: boolean;
  temperature: number;
  api_key_configured: boolean;
  nvidia_api_key_configured?: boolean;
  embedding_api_key_configured?: boolean;
  available_models: string[];
  available_embedding_providers?: Record<string, EmbeddingProviderOption>;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  model: string;
  embedding_provider?: string;
  embedding_model: string;
  embedding_dimension?: number;
  vector_db: string;
  api_key_configured: boolean;
  nvidia_api_key_configured?: boolean;
  embedding_api_key_configured?: boolean;
}

export interface OverviewResponse {
  documents_count: number;
  ready_documents_count: number;
  total_chunks: number;
  knowledge_bases_count: number;
  total_executions: number;
  completed_executions: number;
  failed_executions: number;
  avg_latency_ms: number | null;
  grounding_pass_rate: number | null;
  total_rewrites: number;
  total_tokens: number;
  config: PlatformSettings;
  recent_executions: Array<Record<string, unknown>>;
}

export interface EvalItem {
  question: string;
  expected_answer: string;
  relevant_pages: number[];
}

export interface EvalDataset {
  id: string;
  name: string;
  description: string;
  document_ids: string[];
  items: EvalItem[];
  created_at: string;
}

export interface EvalRunResult {
  index: number;
  question: string;
  expected_answer: string;
  answer: string;
  status: string;
  execution_id: string;
  context_precision: number | null;
  context_recall: number | null;
  faithfulness: number | null;
  answer_relevancy: number | null;
  retrieval_latency_ms: number;
  generation_latency_ms: number;
  total_latency_ms: number;
  total_tokens: number;
  accepted_pages: number[];
  error?: string | null;
}

export interface EvalRun {
  id: string;
  dataset_id: string;
  dataset_name: string;
  created_at: string;
  item_count: number;
  summary: {
    context_precision: number | null;
    context_recall: number | null;
    faithfulness: number | null;
    answer_relevancy: number | null;
    avg_retrieval_latency_ms: number | null;
    avg_generation_latency_ms: number | null;
    avg_total_latency_ms: number | null;
    total_tokens: number;
  };
  results: EvalRunResult[];
}

export interface SystemSnapshot {
  timestamp: string;
  process_rss_mb: number;
  system_ram_total_mb: number;
  system_ram_used_mb: number;
  system_ram_percent: number;
  process_cpu_percent: number;
  system_cpu_percent: number;
}

export interface ResourceAnalyticsResponse {
  range: string;
  execution_count: number;
  indexing_count: number;
  current_system: SystemSnapshot;
  summary: {
    llm_input_tokens: number;
    llm_output_tokens: number;
    total_llm_tokens: number;
    query_embedding_tokens: number;
    indexing_embedding_tokens: number;
    total_embedding_tokens: number;
    embedding_tokens_estimated: boolean;
    total_latency_ms: number;
    avg_latency_ms: number | null;
    p50_latency_ms: number | null;
    p95_latency_ms: number | null;
    p99_latency_ms: number | null;
    peak_ram_mb: number | null;
    api_requests: number;
    failed_requests: number;
    retry_requests: number;
    rate_limit_errors: number;
    estimated_cost_usd: number | null;
    cost_status: 'estimated' | 'unknown' | string;
  };
  timeseries: Array<{
    timestamp: string;
    execution_id: string;
    llm_tokens: number;
    embedding_tokens: number;
    latency_ms: number;
    peak_ram_mb: number;
    process_cpu_percent: number;
    system_cpu_percent: number;
  }>;
  daily: Array<{ date: string; llm_tokens: number; embedding_tokens: number; executions: number }>;
  monthly: Array<{ month: string; llm_tokens: number; embedding_tokens: number; executions: number }>;
  by_model: Array<{
    model: string;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    requests: number;
    estimated_usd: number;
  }>;
  by_node: Array<{
    node: string;
    runs: number;
    total_tokens: number;
    embedding_tokens: number;
    total_latency_ms: number;
    api_requests: number;
  }>;
  recent_indexing: Array<{
    timestamp: string;
    filename: string;
    chunks: number;
    embedding_model: string;
    embedding_tokens: number;
    embedding_tokens_estimated: boolean;
    total_latency_ms: number;
    memory_delta_mb: number;
    process_cpu_percent: number;
  }>;
}
