/**
 * Deterministic, non-overlapping layout coordinates for the exact 18-node
 * DocuMind Self-RAG workflow returned by GET /workflow/definition.
 * Arranged left-to-right in clear visual lanes with space for retry loops.
 */
export const WORKFLOW_NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  // Entry & routing column
  START: { x: 0, y: 240 },
  QUERY_ANALYZER: { x: 200, y: 240 },
  RETRIEVAL_DECISION: { x: 420, y: 240 },

  // Direct branch (top lane)
  DIRECT_GENERATION: { x: 660, y: 50 },

  // Retrieval & grading lane
  HYBRID_RETRIEVAL: { x: 660, y: 240 },
  DOCUMENT_RELEVANCE_GRADER: { x: 900, y: 240 },
  QUERY_REWRITER: { x: 780, y: 420 },

  // Context pipeline
  CONTEXT_FILTER: { x: 1140, y: 240 },
  RERANKER: { x: 1360, y: 240 },
  CONTEXT_ASSEMBLER: { x: 1580, y: 240 },

  // Generation & grounding loop
  ANSWER_GENERATOR: { x: 1810, y: 240 },
  HALLUCINATION_GRADER: { x: 2040, y: 240 },
  CORRECTIVE_RETRIEVAL: { x: 1890, y: 430 },
  ANSWER_REVISION: { x: 2140, y: 430 },

  // Abstain branch (bottom right)
  ABSTAIN: { x: 2300, y: 500 },

  // Final validation & exit
  ANSWER_RELEVANCE_GRADER: { x: 2300, y: 240 },
  FINAL_RESPONSE: { x: 2540, y: 200 },
  END: { x: 2760, y: 200 },
};

export function getNodePosition(nodeId: string, index: number): { x: number; y: number } {
  if (WORKFLOW_NODE_POSITIONS[nodeId]) {
    return WORKFLOW_NODE_POSITIONS[nodeId];
  }
  return { x: (index % 5) * 230, y: Math.floor(index / 5) * 140 };
}
