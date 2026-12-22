export type NodeStatus = 'IDLE' | 'RUNNING' | 'COMPLETED' | 'WARNING' | 'FAILED' | 'SKIPPED';

export type NodeCategory =
  | 'control'
  | 'analysis'
  | 'decision'
  | 'retrieval'
  | 'evaluation'
  | 'correction'
  | 'generation';

export interface WorkflowNodeDef {
  id: string;
  label: string;
  category: NodeCategory;
  description: string;
}

export interface WorkflowEdgeDef {
  id: string;
  source: string;
  target: string;
  label?: string;
  conditional?: boolean;
}

export interface WorkflowDefinition {
  name: string;
  version: string;
  nodes: WorkflowNodeDef[];
  edges: WorkflowEdgeDef[];
}

export interface NodeRuntimeState {
  node: string;
  execution_id: string;
  status: NodeStatus;
  input_summary: Record<string, unknown> | null;
  output_summary: Record<string, unknown> | null;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  model: string | null;
  error: string | null;
  warning?: string | null;
  reason?: string | null;
  retry_count: number;
  runs?: number;
}

export interface ActiveEdge {
  source: string;
  target: string;
  label?: string | null;
  timestamp: string;
}
