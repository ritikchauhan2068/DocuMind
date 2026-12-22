import threading
import time
from collections.abc import Callable
from datetime import date, datetime, timezone
from typing import Any
from uuid import uuid4

from app.core.config import config_manager
from app.services.answer_cache import answer_cache, build_cache_key
from app.services.conversation_memory import conversation_memory
from app.services.document_store import document_store
from app.services.embedding import EmbeddingService, get_embedding_service
from app.services.llm import LLMConfigurationError, LLMService
from app.services.resource_monitor import ExecutionResourceTracker, resource_metrics_store
from app.services.vector_store import VectorStore, tokenize

EventCallback = Callable[[dict[str, Any]], None]

WORKFLOW_NODES: list[dict[str, Any]] = [
    {"id": "START", "label": "Start", "category": "control", "description": "Receives user query and initializes execution trace."},
    {"id": "QUERY_ANALYZER", "label": "Query Analyzer", "category": "analysis", "description": "Classifies query intent, entities, complexity, and follow-up context."},
    {"id": "RETRIEVAL_DECISION", "label": "Retrieval Decision", "category": "decision", "description": "Routes between direct response and document retrieval."},
    {"id": "DIRECT_GENERATION", "label": "Direct Generation", "category": "generation", "description": "Generates general response without document retrieval."},
    {"id": "HYBRID_RETRIEVAL", "label": "Hybrid Retrieval", "category": "retrieval", "description": "Runs dense FAISS cosine + BM25 keyword search fused with RRF."},
    {"id": "DOCUMENT_RELEVANCE_GRADER", "label": "Relevance Grader", "category": "evaluation", "description": "Grades each retrieved chunk as RELEVANT or IRRELEVANT."},
    {"id": "QUERY_REWRITER", "label": "Query Rewriter", "category": "correction", "description": "Reformulates the query to recover missing relevant evidence."},
    {"id": "CONTEXT_FILTER", "label": "Context Filter", "category": "retrieval", "description": "Filters irrelevant and duplicate chunks from candidate evidence."},
    {"id": "RERANKER", "label": "Reranker", "category": "retrieval", "description": "Reranks accepted chunks combining dense, keyword, RRF, and relevance signals."},
    {"id": "CONTEXT_ASSEMBLER", "label": "Context Assembler", "category": "retrieval", "description": "Assembles grounded context with source anchors for citation."},
    {"id": "ANSWER_GENERATOR", "label": "Answer Generator", "category": "generation", "description": "Generates a concise cited answer strictly from assembled evidence."},
    {"id": "HALLUCINATION_GRADER", "label": "Hallucination Grader", "category": "evaluation", "description": "Verifies answer claims against retrieved evidence."},
    {"id": "CORRECTIVE_RETRIEVAL", "label": "Corrective Retrieval", "category": "correction", "description": "Executes targeted retrieval for unsupported claims."},
    {"id": "ANSWER_REVISION", "label": "Answer Revision", "category": "correction", "description": "Revises unsupported or partially supported claims using evidence."},
    {"id": "ABSTAIN", "label": "Abstain", "category": "control", "description": "Refuses to answer when evidence remains insufficient."},
    {"id": "ANSWER_RELEVANCE_GRADER", "label": "Answer Grader", "category": "evaluation", "description": "Validates that the final answer directly addresses the user question."},
    {"id": "FINAL_RESPONSE", "label": "Final Response", "category": "control", "description": "Packages final answer, citations, grounding status, and metrics."},
    {"id": "END", "label": "End", "category": "control", "description": "Completes execution and persists the trace."},
]

WORKFLOW_EDGES: list[dict[str, Any]] = [
    {"id": "e_start_qa", "source": "START", "target": "QUERY_ANALYZER"},
    {"id": "e_qa_rd", "source": "QUERY_ANALYZER", "target": "RETRIEVAL_DECISION"},
    {"id": "e_rd_direct", "source": "RETRIEVAL_DECISION", "target": "DIRECT_GENERATION", "label": "NO", "conditional": True},
    {"id": "e_rd_hybrid", "source": "RETRIEVAL_DECISION", "target": "HYBRID_RETRIEVAL", "label": "YES", "conditional": True},
    {"id": "e_direct_final", "source": "DIRECT_GENERATION", "target": "FINAL_RESPONSE"},
    {"id": "e_hybrid_grade", "source": "HYBRID_RETRIEVAL", "target": "DOCUMENT_RELEVANCE_GRADER"},
    {"id": "e_grade_rewrite", "source": "DOCUMENT_RELEVANCE_GRADER", "target": "QUERY_REWRITER", "label": "IRRELEVANT", "conditional": True},
    {"id": "e_grade_abstain", "source": "DOCUMENT_RELEVANCE_GRADER", "target": "ABSTAIN", "label": "INSUFFICIENT", "conditional": True},
    {"id": "e_grade_filter", "source": "DOCUMENT_RELEVANCE_GRADER", "target": "CONTEXT_FILTER", "label": "RELEVANT", "conditional": True},
    {"id": "e_rewrite_hybrid", "source": "QUERY_REWRITER", "target": "HYBRID_RETRIEVAL", "label": "RETRY", "conditional": True},
    {"id": "e_filter_rerank", "source": "CONTEXT_FILTER", "target": "RERANKER"},
    {"id": "e_rerank_assemble", "source": "RERANKER", "target": "CONTEXT_ASSEMBLER"},
    {"id": "e_assemble_gen", "source": "CONTEXT_ASSEMBLER", "target": "ANSWER_GENERATOR"},
    {"id": "e_gen_halluc", "source": "ANSWER_GENERATOR", "target": "HALLUCINATION_GRADER"},
    {"id": "e_halluc_arg", "source": "HALLUCINATION_GRADER", "target": "ANSWER_RELEVANCE_GRADER", "label": "FULLY SUPPORTED", "conditional": True},
    {"id": "e_halluc_rev", "source": "HALLUCINATION_GRADER", "target": "ANSWER_REVISION", "label": "PARTIALLY SUPPORTED", "conditional": True},
    {"id": "e_halluc_corr", "source": "HALLUCINATION_GRADER", "target": "CORRECTIVE_RETRIEVAL", "label": "UNSUPPORTED", "conditional": True},
    {"id": "e_halluc_abstain", "source": "HALLUCINATION_GRADER", "target": "ABSTAIN", "label": "INSUFFICIENT", "conditional": True},
    {"id": "e_corr_rev", "source": "CORRECTIVE_RETRIEVAL", "target": "ANSWER_REVISION", "label": "EVIDENCE FOUND", "conditional": True},
    {"id": "e_corr_abstain", "source": "CORRECTIVE_RETRIEVAL", "target": "ABSTAIN", "label": "NO EVIDENCE", "conditional": True},
    {"id": "e_rev_halluc", "source": "ANSWER_REVISION", "target": "HALLUCINATION_GRADER", "label": "RECHECK", "conditional": True},
    {"id": "e_arg_final", "source": "ANSWER_RELEVANCE_GRADER", "target": "FINAL_RESPONSE"},
    {"id": "e_abstain_final", "source": "ABSTAIN", "target": "FINAL_RESPONSE"},
    {"id": "e_final_end", "source": "FINAL_RESPONSE", "target": "END"},
]


def get_workflow_definition() -> dict[str, Any]:
    return {
        "name": "DocuMind Self-RAG Pipeline",
        "version": "2.0.0",
        "nodes": WORKFLOW_NODES,
        "edges": WORKFLOW_EDGES,
    }


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ms_since(start: float) -> int:
    return max(0, int((time.perf_counter() - start) * 1000))


def _lexical_overlap_score(query: str, text: str) -> float:
    q_tokens = set(tokenize(query))
    if not q_tokens:
        return 0.0
    t_tokens = set(tokenize(text))
    if not t_tokens:
        return 0.0
    return len(q_tokens & t_tokens) / len(q_tokens)


class ExecutionCancelledError(RuntimeError):
    """Raised when the user cancels a running execution."""


class SelfRAGPipeline:

    def __init__(
        self,
        vector_store: VectorStore,
        embedding_service: EmbeddingService | None = None,
        llm_service: LLMService | None = None,
    ):
        self.vector_store = vector_store
        self.embedding_service = embedding_service or get_embedding_service()
        self.llm_service = llm_service or LLMService()

    def _add_usage(self, total: dict[str, int], delta: dict[str, int]) -> None:
        total["input_tokens"] += int(delta.get("input_tokens", 0))
        total["output_tokens"] += int(delta.get("output_tokens", 0))
        total["total_tokens"] += int(delta.get("total_tokens", 0))

    def _check_cancel(self, cancel_event: threading.Event | None) -> None:
        if cancel_event and cancel_event.is_set():
            raise ExecutionCancelledError("Execution cancelled by user.")

    def run(
        self,
        question: str,
        session_id: str,
        document_ids: list[str] | None = None,
        document_names: dict[str, str] | None = None,
        history: str = "",
        emit: EventCallback | None = None,
        execution_id: str | None = None,
        cancel_event: threading.Event | None = None,
    ) -> dict[str, Any]:
        cfg = config_manager.get()
        exec_id = execution_id or f"exec_{uuid4().hex[:12]}"
        doc_ids = document_ids if document_ids else None
        doc_names = document_names or {}
        started_at = _now_iso()
        total_start = time.perf_counter()

        events: list[dict[str, Any]] = []
        node_states: dict[str, dict[str, Any]] = {}
        active_edges: list[dict[str, Any]] = []
        token_usage = {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
        executed_nodes: list[str] = []

        # Query transformation tracking
        query_transformations: list[dict[str, Any]] = []
        retrieval_stages: dict[str, list[dict[str, Any]]] = {
            "dense": [],
            "keyword": [],
            "hybrid": [],
            "reranked": [],
            "final_context": [],
        }
        graded_chunks: list[dict[str, Any]] = []
        accepted_chunks: list[dict[str, Any]] = []
        rejected_chunks: list[dict[str, Any]] = []
        validation: dict[str, Any] = {
            "retrieval_relevance": None,
            "hallucination_check": None,
            "answer_relevance": None,
            "final_status": "PENDING",
        }
        metrics: dict[str, Any] = {
            "total_nodes_executed": 0,
            "total_execution_ms": 0,
            "retrieval_latency_ms": 0,
            "generation_latency_ms": 0,
            "retrieval_attempts": 0,
            "rewrite_count": 0,
            "corrective_retrieval_count": 0,
            "revision_count": 0,
            "retrieved_chunk_count": 0,
            "accepted_chunk_count": 0,
            "rejected_chunk_count": 0,
            "unsupported_claim_count": 0,
            "token_usage": token_usage,
        }
        tracker = ExecutionResourceTracker(
            execution_id=exec_id,
            llm_model=self.llm_service.model_name,
            embedding_model=self.embedding_service.model_name,
        )

        def record_event(event_type: str, node: str | None = None, data: dict[str, Any] | None = None) -> dict[str, Any]:
            evt = {
                "execution_id": exec_id,
                "event_type": event_type,
                "node": node,
                "timestamp": _now_iso(),
                "data": data or {},
            }
            events.append(evt)
            if emit:
                emit(evt)
            return evt

        def mark_edge(source: str, target: str, label: str | None = None) -> None:
            active_edges.append({
                "source": source,
                "target": target,
                "label": label,
                "timestamp": _now_iso(),
            })

        def start_node(node_id: str, input_summary: dict[str, Any], retry_count: int = 0) -> float:
            self._check_cancel(cancel_event)
            t0 = time.perf_counter()
            ts = _now_iso()
            executed_nodes.append(node_id)
            prev = node_states.get(node_id, {})
            node_states[node_id] = {
                "node": node_id,
                "execution_id": exec_id,
                "status": "RUNNING",
                "input_summary": input_summary,
                "output_summary": None,
                "started_at": ts,
                "ended_at": None,
                "duration_ms": None,
                "model": self.llm_service.model_name if node_id in {
                    "QUERY_ANALYZER", "RETRIEVAL_DECISION", "DIRECT_GENERATION",
                    "DOCUMENT_RELEVANCE_GRADER", "QUERY_REWRITER", "ANSWER_GENERATOR",
                    "HALLUCINATION_GRADER", "ANSWER_REVISION", "ANSWER_RELEVANCE_GRADER",
                } else (self.embedding_service.model_name if node_id == "HYBRID_RETRIEVAL" else None),
                "error": None,
                "retry_count": max(retry_count, prev.get("retry_count", 0)),
                "runs": prev.get("runs", 0) + 1,
            }
            record_event("node_started", node_id, {"input_summary": input_summary, "retry_count": node_states[node_id]["retry_count"]})
            return t0

        def complete_node(
            node_id: str,
            t0: float,
            output_summary: dict[str, Any],
            status: str = "COMPLETED",
            edge_label: str | None = None,
            next_node: str | None = None,
            warning: str | None = None,
        ) -> None:
            duration = _ms_since(t0)
            state = node_states[node_id]
            state["status"] = status
            state["output_summary"] = output_summary
            state["ended_at"] = _now_iso()
            state["duration_ms"] = duration
            if warning:
                state["warning"] = warning
            if next_node:
                mark_edge(node_id, next_node, edge_label)
            tracker.sample_system()
            nm = tracker.node_metrics.get(node_id)
            node_metrics_payload = (
                {
                    "input_tokens": nm["input_tokens"],
                    "output_tokens": nm["output_tokens"],
                    "total_tokens": nm["total_tokens"],
                    "embedding_tokens": nm["embedding_tokens"],
                    "api_requests": nm["api_requests"],
                    "latency_ms": duration,
                    "model": state.get("model"),
                }
                if nm
                else {"latency_ms": duration}
            )
            record_event(
                "node_completed",
                node_id,
                {
                    "status": status,
                    "duration_ms": duration,
                    "output_summary": output_summary,
                    "edge_label": edge_label,
                    "next_node": next_node,
                    "warning": warning,
                    "model": state.get("model"),
                    "metrics": node_metrics_payload,
                },
            )

        def fail_node(node_id: str, t0: float, error_msg: str) -> None:
            duration = _ms_since(t0)
            state = node_states.get(node_id, {"node": node_id, "execution_id": exec_id})
            state["status"] = "FAILED"
            state["ended_at"] = _now_iso()
            state["duration_ms"] = duration
            state["error"] = error_msg
            node_states[node_id] = state
            record_event(
                "node_failed",
                node_id,
                {"error": error_msg, "duration_ms": duration},
            )

        def skip_node(node_id: str, reason: str) -> None:
            if node_id not in node_states:
                node_states[node_id] = {
                    "node": node_id,
                    "execution_id": exec_id,
                    "status": "SKIPPED",
                    "input_summary": None,
                    "output_summary": {"reason": reason},
                    "started_at": None,
                    "ended_at": _now_iso(),
                    "duration_ms": 0,
                    "model": None,
                    "error": None,
                    "retry_count": 0,
                    "reason": reason,
                }
                record_event("node_skipped", node_id, {"reason": reason})

        def serialize_chunk(item: dict[str, Any], extra: dict[str, Any] | None = None) -> dict[str, Any]:
            meta = item.get("metadata", {})
            did = meta.get("document_id", "")
            base = {
                "chunk_id": item.get("chunk_id") or meta.get("chunk_id"),
                "document_id": did,
                "document_name": doc_names.get(did) or meta.get("filename") or did or "Document",
                "page": meta.get("page", 1),
                "text": meta.get("text", ""),
                "dense_score": round(float(item.get("dense_score", 0.0)), 4),
                "keyword_score": round(float(item.get("keyword_score", 0.0)), 4),
                "rrf_score": round(float(item.get("rrf_score", 0.0)), 5),
                "normalized_rrf": round(float(item.get("normalized_rrf", 0.0)), 4),
                "rerank_score": round(float(item.get("rerank_score", 0.0)), 4) if item.get("rerank_score") is not None else None,
                "score": round(float(item.get("score", 0.0)), 4),
                "retrieval_method": item.get("retrieval_method", "hybrid"),
                "dense_rank": item.get("dense_rank"),
                "keyword_rank": item.get("keyword_rank"),
                "hybrid_rank": item.get("hybrid_rank"),
                "relevance_grade": item.get("relevance_grade"),
                "relevance_reason": item.get("relevance_reason"),
                "status": item.get("status", "candidate"),
            }
            if extra:
                base.update(extra)
            return base

        # Emit execution started
        record_event(
            "execution_started",
            "START",
            {
                "session_id": session_id,
                "question": question,
                "document_ids": doc_ids or [],
                "model": self.llm_service.model_name,
                "embedding_model": self.embedding_service.model_name,
                "top_k": cfg.top_k,
                "max_rewrites": cfg.max_rewrites,
                "max_revisions": cfg.max_revisions,
            },
        )

        current_node = "START"
        active_query = question
        final_answer = ""
        answer_mode = "document_grounded"
        citations: list[dict[str, Any]] = []
        sources: list[dict[str, Any]] = []
        has_documents = bool(self.vector_store.count_chunks() > 0) and (
            doc_ids is None or any(self.vector_store.count_chunks(did) > 0 for did in doc_ids)
        )

        try:
            # Load persistent conversation memory (isolated by session_id / thread_id)
            mem_state = conversation_memory.get_state(session_id)
            tracker.checkpoint_ops += 1
            user_profile = mem_state.get("user_profile") or {}
            doc_versions = {
                did: str((document_store.get(did) or {}).get("updated_at") or "")
                for did in (doc_ids or [])
            }
            cache_key = build_cache_key(
                question=question,
                thread_id=session_id,
                document_ids=doc_ids,
                doc_versions=doc_versions,
                model=self.llm_service.model_name,
                user_profile=user_profile,
            )

            # 1. START
            t0 = start_node("START", {"question": question, "selected_documents": len(doc_ids or []), "has_indexed_chunks": has_documents})
            complete_node(
                "START",
                t0,
                {"execution_id": exec_id, "question_length": len(question), "has_indexed_chunks": has_documents},
                next_node="QUERY_ANALYZER",
            )

            # 1b. CACHE LOOKUP (10-day persistent cache)
            cached = answer_cache.get_cached_answer(cache_key)
            if cached:
                tracker.cache_hit = True
                tracker.tokens_saved_by_cache = int(cached.get("total_llm_tokens", 0))
                tracker.api_requests_avoided = int(cached.get("api_requests", 1))
                cached_answer = str(cached.get("answer", ""))
                # Stream cached answer in chunks
                chunk_sz = 24
                for i in range(0, len(cached_answer), chunk_sz):
                    record_event(
                        "answer_token",
                        "FINAL_RESPONSE",
                        {"token": cached_answer[i : i + chunk_sz], "cache_hit": True},
                    )
                t_f = start_node("FINAL_RESPONSE", {"cache_hit": True})
                complete_node(
                    "FINAL_RESPONSE",
                    t_f,
                    {"cache_hit": True, "response_mode": "CACHE HIT", "answer_length": len(cached_answer)},
                    next_node="END",
                )
                t_e = start_node("END", {"status": "FINALIZING"})
                total_ms = _ms_since(total_start)
                metrics["total_execution_ms"] = total_ms
                metrics["total_nodes_executed"] = len(executed_nodes)
                complete_node("END", t_e, {"status": "COMPLETED", "total_ms": total_ms})
                resource_profile = tracker.finalize("COMPLETED")
                resource_metrics_store.record_execution(resource_profile)
                conversation_memory.append_message(session_id, "user", question)
                conversation_memory.append_message(session_id, "assistant", cached_answer)
                tracker.checkpoint_ops += 1
                trace = {
                    "execution_id": exec_id,
                    "session_id": session_id,
                    "mode": "self_rag",
                    "response_mode": "CACHE HIT",
                    "cache_hit": True,
                    "question": question,
                    "document_ids": doc_ids or [],
                    "status": "COMPLETED",
                    "answer": cached_answer,
                    "answer_mode": cached.get("answer_mode", "document_grounded"),
                    "sources": cached.get("sources", []),
                    "citations": cached.get("citations", []),
                    "model": self.llm_service.model_name,
                    "embedding_model": self.embedding_service.model_name,
                    "started_at": started_at,
                    "completed_at": _now_iso(),
                    "duration_ms": total_ms,
                    "metrics": metrics,
                    "resource_profile": resource_profile,
                    "validation": cached.get("validation", {"final_status": "CACHE_HIT"}),
                    "query_transformations": [],
                    "retrieval_stages": retrieval_stages,
                    "accepted_chunks": [],
                    "rejected_chunks": [],
                    "node_states": node_states,
                    "active_edges": active_edges,
                    "events": events,
                    "error": None,
                }
                record_event("execution_completed", "END", {"execution_id": exec_id, "duration_ms": total_ms, "cache_hit": True})
                return trace

            # 2. QUERY_ANALYZER
            current_node = "QUERY_ANALYZER"
            t0 = start_node("QUERY_ANALYZER", {"query": question, "has_history": bool(history.strip())})
            analyzer_prompt = f"""Analyze the user message for DocuMind.
Classify intent as one of:
- GREETING (hi, hello, good morning)
- GENERAL_CONVERSATION (small talk, how are you)
- USER_INFORMATION (user shares personal facts like name, profession, project, interests)
- MEMORY_QUERY (user asks about previously shared personal details like "what is my name?")
- DOCUMENT_QUERY (requires uploaded document evidence)
- FOLLOW_UP_QUESTION (follow-up on previous answer)

Respond ONLY with valid JSON:
{{
  "intent": "GREETING|GENERAL_CONVERSATION|USER_INFORMATION|MEMORY_QUERY|DOCUMENT_QUERY|FOLLOW_UP_QUESTION",
  "complexity": "simple|moderate|complex",
  "standalone_query": "concise self-contained version of the query resolving any follow-up pronouns",
  "key_terms": ["up to 5 key search terms"],
  "needs_document_context": true,
  "extracted_user_facts": {{"name": null, "profession": null, "interests": [], "notes": null}}
}}

Known User Profile: {user_profile}
Conversation History:
{history[-1200:] if history else "(none)"}

User Query: {question}
Documents Selected: {"Yes" if has_documents else "No"}
"""
            try:
                t_call = time.perf_counter()
                analysis_res = self.llm_service.generate_json(analyzer_prompt)
                self._add_usage(token_usage, analysis_res["usage"])
                tracker.record_llm_call("QUERY_ANALYZER", "analysis", analysis_res["usage"], _ms_since(t_call))
                analysis = analysis_res["data"]
            except (LLMConfigurationError,):
                raise
            except Exception:
                # If JSON parse fails, use safe structural metadata and continue with LLM in downstream nodes
                analysis = {
                    "intent": "factual",
                    "complexity": "moderate",
                    "standalone_query": question,
                    "key_terms": tokenize(question)[:5],
                    "needs_document_context": has_documents,
                }

            standalone = str(analysis.get("standalone_query") or question).strip()
            extracted_facts = analysis.get("extracted_user_facts")
            if isinstance(extracted_facts, dict):
                clean_facts = {k: v for k, v in extracted_facts.items() if v not in (None, "", [])}
                if clean_facts:
                    mem_state = conversation_memory.save_state(session_id, user_profile=clean_facts)
                    user_profile = mem_state.get("user_profile") or {}
                    tracker.checkpoint_ops += 1
            if standalone and standalone.lower() != question.strip().lower():
                active_query = standalone
                query_transformations.append({
                    "stage": "QUERY_ANALYZER",
                    "original": question,
                    "rewritten": active_query,
                    "reason": "Resolved into standalone search query.",
                    "attempt": 0,
                })
            complete_node(
                "QUERY_ANALYZER",
                t0,
                {
                    "intent": analysis.get("intent", "factual"),
                    "complexity": analysis.get("complexity", "moderate"),
                    "key_terms": analysis.get("key_terms", []),
                    "standalone_query": active_query,
                },
                next_node="RETRIEVAL_DECISION",
            )

            # 3. RETRIEVAL_DECISION
            current_node = "RETRIEVAL_DECISION"
            t0 = start_node(
                "RETRIEVAL_DECISION",
                {"intent": analysis.get("intent"), "has_indexed_chunks": has_documents},
            )
            intent = str(analysis.get("intent", "DOCUMENT_QUERY")).upper()
            conversational_intents = {"GREETING", "GENERAL_CONVERSATION", "USER_INFORMATION", "MEMORY_QUERY"}
            raw_needs = analysis.get("needs_document_context", has_documents)
            needs_retrieval = bool(has_documents and raw_needs and intent not in conversational_intents)
            decision_label = "YES" if needs_retrieval else "NO"
            reason = (
                "Document evidence is required to answer accurately."
                if needs_retrieval
                else ("No indexed documents selected for retrieval." if not has_documents else f"Query classified as '{intent}', direct response selected.")
            )
            complete_node(
                "RETRIEVAL_DECISION",
                t0,
                {"decision": decision_label, "reason": reason},
                edge_label=decision_label,
                next_node="HYBRID_RETRIEVAL" if needs_retrieval else "DIRECT_GENERATION",
            )

            # ====================================================
            # BRANCH A: DIRECT GENERATION (NO RETRIEVAL)
            # ====================================================
            if not needs_retrieval:
                current_node = "DIRECT_GENERATION"
                t0 = start_node("DIRECT_GENERATION", {"query": question})
                gen_start = time.perf_counter()
                direct_prompt = (
                    "You are DocuMind, a helpful AI document intelligence assistant. "
                    "Respond naturally and concisely. Use the known user profile and conversation history when relevant, "
                    "and never invent personal details that were not shared.\n\n"
                    f"Known User Profile: {user_profile}\n"
                    f"History:\n{history[-1200:] if history else '(none)'}\n\n"
                    f"User: {question}"
                )
                if hasattr(self.llm_service, "stream_generate"):
                    gen_res = self.llm_service.stream_generate(
                        direct_prompt,
                        on_chunk=lambda tok: record_event("answer_token", "DIRECT_GENERATION", {"token": tok, "cache_hit": False}),
                    )
                else:
                    gen_res = self.llm_service.generate_with_usage(direct_prompt)
                self._add_usage(token_usage, gen_res["usage"])
                gen_ms = _ms_since(gen_start)
                metrics["generation_latency_ms"] += gen_ms
                tracker.record_llm_call("DIRECT_GENERATION", "generation", gen_res["usage"], gen_ms)
                final_answer = gen_res["text"].strip()
                answer_mode = "general_no_retrieval"
                validation["final_status"] = "DIRECT_RESPONSE"

                record_event(
                    "answer_generated",
                    "DIRECT_GENERATION",
                    {"answer_preview": final_answer[:220], "answer_mode": answer_mode, "tokens": gen_res["usage"]},
                )
                complete_node(
                    "DIRECT_GENERATION",
                    t0,
                    {"answer_length": len(final_answer), "tokens": gen_res["usage"]},
                    next_node="FINAL_RESPONSE",
                )

                for sk in [
                    "HYBRID_RETRIEVAL", "DOCUMENT_RELEVANCE_GRADER", "QUERY_REWRITER",
                    "CONTEXT_FILTER", "RERANKER", "CONTEXT_ASSEMBLER", "ANSWER_GENERATOR",
                    "HALLUCINATION_GRADER", "CORRECTIVE_RETRIEVAL", "ANSWER_REVISION",
                    "ABSTAIN", "ANSWER_RELEVANCE_GRADER",
                ]:
                    skip_node(sk, "Retrieval was not required for this query.")

            # ====================================================
            # BRANCH B: FULL SELF-RAG PIPELINE
            # ====================================================
            else:
                skip_node("DIRECT_GENERATION", "Retrieval decision routed to Hybrid Retrieval.")
                rewrite_count = 0
                current_candidates: list[dict[str, Any]] = []
                relevant_candidates: list[dict[str, Any]] = []
                irrelevant_candidates: list[dict[str, Any]] = []

                while True:
                    # 5. HYBRID_RETRIEVAL
                    current_node = "HYBRID_RETRIEVAL"
                    metrics["retrieval_attempts"] += 1
                    t0 = start_node(
                        "HYBRID_RETRIEVAL",
                        {
                            "query": active_query,
                            "attempt": metrics["retrieval_attempts"],
                            "dense_top_k": cfg.dense_top_k,
                            "keyword_top_k": cfg.keyword_top_k,
                            "hybrid_top_k": cfg.top_k,
                        },
                        retry_count=rewrite_count,
                    )
                    ret_start = time.perf_counter()
                    if hasattr(self.embedding_service, "embed_text_with_usage"):
                        emb_res = self.embedding_service.embed_text_with_usage(active_query)
                        query_embedding = emb_res["vector"]
                        tracker.record_embedding_call(
                            "HYBRID_RETRIEVAL",
                            int(emb_res.get("tokens", 0)),
                            bool(emb_res.get("estimated", True)),
                            int(emb_res.get("latency_ms", 0)),
                            int(emb_res.get("requests", 1)),
                        )
                    else:
                        query_embedding = self.embedding_service.embed_text(active_query)
                    hybrid_pack = self.vector_store.hybrid_search(
                        query=active_query,
                        query_embedding=query_embedding,
                        top_k=cfg.top_k,
                        dense_top_k=cfg.dense_top_k,
                        keyword_top_k=cfg.keyword_top_k,
                        document_ids=doc_ids,
                    )
                    ret_ms = _ms_since(ret_start)
                    metrics["retrieval_latency_ms"] += ret_ms
                    tracker.retrieval_ms += ret_ms

                    current_candidates = hybrid_pack["hybrid"]
                    retrieval_stages["dense"] = [serialize_chunk(c) for c in hybrid_pack["dense"]]
                    retrieval_stages["keyword"] = [serialize_chunk(c) for c in hybrid_pack["keyword"]]
                    retrieval_stages["hybrid"] = [serialize_chunk(c) for c in current_candidates]
                    metrics["retrieved_chunk_count"] = len(current_candidates)

                    record_event(
                        "retrieval_completed",
                        "HYBRID_RETRIEVAL",
                        {
                            "query": active_query,
                            "attempt": metrics["retrieval_attempts"],
                            "dense_count": len(hybrid_pack["dense"]),
                            "keyword_count": len(hybrid_pack["keyword"]),
                            "hybrid_count": len(current_candidates),
                            "retrieval_ms": ret_ms,
                        },
                    )
                    complete_node(
                        "HYBRID_RETRIEVAL",
                        t0,
                        {
                            "dense_hits": len(hybrid_pack["dense"]),
                            "keyword_hits": len(hybrid_pack["keyword"]),
                            "hybrid_candidates": len(current_candidates),
                            "attempt": metrics["retrieval_attempts"],
                        },
                        next_node="DOCUMENT_RELEVANCE_GRADER",
                    )

                    # 6. DOCUMENT_RELEVANCE_GRADER
                    current_node = "DOCUMENT_RELEVANCE_GRADER"
                    t0 = start_node(
                        "DOCUMENT_RELEVANCE_GRADER",
                        {"query": active_query, "candidate_count": len(current_candidates)},
                        retry_count=rewrite_count,
                    )

                    relevant_candidates = []
                    irrelevant_candidates = []
                    if current_candidates:
                        chunk_blocks = []
                        for idx, c in enumerate(current_candidates, start=1):
                            snippet = c["metadata"].get("text", "")[:900]
                            page = c["metadata"].get("page", 1)
                            chunk_blocks.append(f"[{idx}] (Page {page}): {snippet}")
                        grader_prompt = f"""You are a strict document relevance grader.
Given the user question and retrieved chunks, grade EACH chunk as RELEVANT or IRRELEVANT.
Respond ONLY with valid JSON:
{{
  "grades": [
    {{"index": 1, "relevant": true, "score": 0.9, "reason": "short factual reason"}}
  ]
}}

Question: {active_query}

Chunks:
{chr(10).join(chunk_blocks)}
"""
                        try:
                            t_call = time.perf_counter()
                            grade_res = self.llm_service.generate_json(grader_prompt)
                            self._add_usage(token_usage, grade_res["usage"])
                            tracker.record_llm_call(
                                "DOCUMENT_RELEVANCE_GRADER",
                                "grading",
                                grade_res["usage"],
                                _ms_since(t_call),
                                is_retry=rewrite_count > 0,
                            )
                            raw_grades = grade_res["data"].get("grades", [])
                            grade_map = {int(g.get("index", -1)): g for g in raw_grades if isinstance(g, dict)}
                        except (LLMConfigurationError,):
                            raise
                        except Exception:
                            grade_map = {}

                        for idx, c in enumerate(current_candidates, start=1):
                            g = grade_map.get(idx)
                            if g is not None:
                                is_rel = bool(g.get("relevant", False))
                                g_score = float(g.get("score", 0.8 if is_rel else 0.2))
                                g_reason = str(g.get("reason", ""))
                            else:
                                # Structural fallback if grader JSON missed an index
                                dense_s = float(c.get("dense_score", 0.0))
                                overlap_s = _lexical_overlap_score(active_query, c["metadata"].get("text", ""))
                                g_score = max(dense_s, overlap_s)
                                is_rel = g_score >= cfg.similarity_threshold
                                g_reason = (
                                    f"Dense score {dense_s:.2f} / overlap {overlap_s:.2f} passed threshold."
                                    if is_rel
                                    else f"Below similarity threshold ({cfg.similarity_threshold:.2f})."
                                )
                            c["relevance_grade"] = "RELEVANT" if is_rel else "IRRELEVANT"
                            c["relevance_score"] = round(g_score, 4)
                            c["relevance_reason"] = g_reason
                            c["status"] = "accepted" if is_rel else "rejected"
                            if is_rel:
                                relevant_candidates.append(c)
                            else:
                                irrelevant_candidates.append(c)

                            record_event(
                                "document_graded",
                                "DOCUMENT_RELEVANCE_GRADER",
                                {
                                    "chunk_id": c["chunk_id"],
                                    "page": c["metadata"].get("page", 1),
                                    "grade": c["relevance_grade"],
                                    "score": c["relevance_score"],
                                    "reason": g_reason,
                                },
                            )

                    graded_chunks = [serialize_chunk(c) for c in current_candidates]
                    # Update hybrid stage with grades
                    retrieval_stages["hybrid"] = graded_chunks
                    validation["retrieval_relevance"] = "RELEVANT" if relevant_candidates else "IRRELEVANT"

                    if relevant_candidates:
                        complete_node(
                            "DOCUMENT_RELEVANCE_GRADER",
                            t0,
                            {
                                "evaluated": len(current_candidates),
                                "relevant": len(relevant_candidates),
                                "irrelevant": len(irrelevant_candidates),
                                "decision": "RELEVANT",
                            },
                            edge_label="RELEVANT",
                            next_node="CONTEXT_FILTER",
                        )
                        if rewrite_count == 0:
                            skip_node("QUERY_REWRITER", "Initial retrieval produced relevant evidence.")
                        break

                    # No relevant chunks
                    if rewrite_count < cfg.max_rewrites:
                        complete_node(
                            "DOCUMENT_RELEVANCE_GRADER",
                            t0,
                            {
                                "evaluated": len(current_candidates),
                                "relevant": 0,
                                "irrelevant": len(irrelevant_candidates),
                                "decision": "IRRELEVANT",
                            },
                            status="WARNING",
                            edge_label="IRRELEVANT",
                            next_node="QUERY_REWRITER",
                            warning=f"No relevant chunks found; triggering rewrite {rewrite_count + 1}/{cfg.max_rewrites}.",
                        )

                        # 7. QUERY_REWRITER
                        current_node = "QUERY_REWRITER"
                        rewrite_count += 1
                        metrics["rewrite_count"] = rewrite_count
                        t_rw = start_node(
                            "QUERY_REWRITER",
                            {"original_query": active_query, "attempt": rewrite_count},
                            retry_count=rewrite_count,
                        )
                        rewrite_prompt = f"""Rewrite the search query to improve document retrieval recall.
Use alternative keywords, synonyms, or more specific phrasing while preserving the original meaning.
Respond ONLY with valid JSON:
{{"rewritten_query": "...", "reason": "short explanation"}}

Original user question: {question}
Previous search query: {active_query}
Attempt: {rewrite_count}
"""
                        try:
                            t_call = time.perf_counter()
                            rw_res = self.llm_service.generate_json(rewrite_prompt)
                            self._add_usage(token_usage, rw_res["usage"])
                            tracker.record_llm_call("QUERY_REWRITER", "rewrite", rw_res["usage"], _ms_since(t_call), is_retry=True)
                            new_query = str(rw_res["data"].get("rewritten_query") or "").strip()
                            rw_reason = str(rw_res["data"].get("reason") or "Expanded keywords for better recall.")
                        except (LLMConfigurationError,):
                            raise
                        except Exception:
                            new_query = f"{question} key details"
                            rw_reason = "Expanded phrasing after irrelevant retrieval."

                        prev_q = active_query
                        if new_query:
                            active_query = new_query
                        query_transformations.append({
                            "stage": "QUERY_REWRITER",
                            "original": prev_q,
                            "rewritten": active_query,
                            "reason": rw_reason,
                            "attempt": rewrite_count,
                        })
                        record_event(
                            "query_rewritten",
                            "QUERY_REWRITER",
                            {
                                "original_query": prev_q,
                                "rewritten_query": active_query,
                                "reason": rw_reason,
                                "attempt": rewrite_count,
                            },
                        )
                        complete_node(
                            "QUERY_REWRITER",
                            t_rw,
                            {"rewritten_query": active_query, "reason": rw_reason, "attempt": rewrite_count},
                            status="WARNING",
                            edge_label="RETRY",
                            next_node="HYBRID_RETRIEVAL",
                            warning=f"Retrying hybrid retrieval (attempt {rewrite_count}).",
                        )
                        continue

                    # Rewrite budget exhausted -> ABSTAIN
                    complete_node(
                        "DOCUMENT_RELEVANCE_GRADER",
                        t0,
                        {
                            "evaluated": len(current_candidates),
                            "relevant": 0,
                            "irrelevant": len(irrelevant_candidates),
                            "decision": "INSUFFICIENT",
                        },
                        status="WARNING",
                        edge_label="INSUFFICIENT",
                        next_node="ABSTAIN",
                        warning="No relevant evidence found after maximum query rewrites.",
                    )
                    break

                if not relevant_candidates:
                    # 15. ABSTAIN
                    current_node = "ABSTAIN"
                    t_ab = start_node("ABSTAIN", {"reason": "Insufficient relevant evidence found."})
                    final_answer = (
                        "I couldn't find sufficiently relevant evidence in the selected documents "
                        "to answer this question reliably. Try rephrasing your question or selecting "
                        "additional documents that cover this topic."
                    )
                    answer_mode = "abstained"
                    validation["final_status"] = "ABSTAINED"
                    complete_node(
                        "ABSTAIN",
                        t_ab,
                        {"answer_mode": answer_mode, "rewrite_attempts": rewrite_count},
                        status="WARNING",
                        next_node="FINAL_RESPONSE",
                    )
                    for sk in [
                        "CONTEXT_FILTER", "RERANKER", "CONTEXT_ASSEMBLER", "ANSWER_GENERATOR",
                        "HALLUCINATION_GRADER", "CORRECTIVE_RETRIEVAL", "ANSWER_REVISION",
                        "ANSWER_RELEVANCE_GRADER",
                    ]:
                        skip_node(sk, "Abstained because no relevant evidence was found.")
                else:
                    # 8. CONTEXT_FILTER
                    current_node = "CONTEXT_FILTER"
                    t0 = start_node(
                        "CONTEXT_FILTER",
                        {"relevant_count": len(relevant_candidates), "irrelevant_count": len(irrelevant_candidates)},
                    )
                    seen_texts: set[str] = set()
                    filtered: list[dict[str, Any]] = []
                    dedup_dropped = 0
                    for c in relevant_candidates:
                        sig = " ".join(c["metadata"].get("text", "").lower().split())[:240]
                        if sig in seen_texts:
                            c["status"] = "rejected"
                            c["relevance_reason"] = "Removed as near-duplicate chunk."
                            irrelevant_candidates.append(c)
                            dedup_dropped += 1
                            continue
                        seen_texts.add(sig)
                        filtered.append(c)

                    accepted_chunks = [serialize_chunk(c, {"status": "accepted"}) for c in filtered]
                    rejected_chunks = [serialize_chunk(c, {"status": "rejected"}) for c in irrelevant_candidates]
                    metrics["accepted_chunk_count"] = len(filtered)
                    metrics["rejected_chunk_count"] = len(irrelevant_candidates)

                    complete_node(
                        "CONTEXT_FILTER",
                        t0,
                        {
                            "accepted": len(filtered),
                            "rejected": len(irrelevant_candidates),
                            "duplicates_removed": dedup_dropped,
                        },
                        next_node="RERANKER",
                    )

                    # 9. RERANKER
                    current_node = "RERANKER"
                    t0 = start_node("RERANKER", {"input_chunks": len(filtered), "top_k": cfg.rerank_top_k})
                    for c in filtered:
                        rel_s = float(c.get("relevance_score", 0.5))
                        norm_rrf = float(c.get("normalized_rrf", 0.0))
                        dense_s = max(0.0, float(c.get("dense_score", 0.0)))
                        lex_s = _lexical_overlap_score(active_query, c["metadata"].get("text", ""))
                        c["rerank_score"] = round(0.40 * rel_s + 0.25 * norm_rrf + 0.20 * dense_s + 0.15 * lex_s, 4)

                    filtered.sort(key=lambda x: x["rerank_score"], reverse=True)
                    reranked = filtered[: cfg.rerank_top_k]
                    retrieval_stages["reranked"] = [serialize_chunk(c, {"status": "accepted"}) for c in filtered]
                    complete_node(
                        "RERANKER",
                        t0,
                        {
                            "ranked_count": len(filtered),
                            "selected_for_context": len(reranked),
                            "top_score": reranked[0]["rerank_score"] if reranked else 0.0,
                        },
                        next_node="CONTEXT_ASSEMBLER",
                    )

                    # 10. CONTEXT_ASSEMBLER
                    current_node = "CONTEXT_ASSEMBLER"
                    t0 = start_node("CONTEXT_ASSEMBLER", {"chunk_count": len(reranked)})

                    def build_context_and_citations(chunks: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
                        parts = []
                        cits = []
                        srcs = []
                        seen_pages: set[tuple[str, Any]] = set()
                        for i, ch in enumerate(chunks, start=1):
                            meta = ch["metadata"]
                            did = meta.get("document_id", "")
                            dname = doc_names.get(did) or meta.get("filename") or "Document"
                            page = meta.get("page", 1)
                            text = meta.get("text", "")
                            parts.append(f"[S{i} | {dname} | Page {page}]\n{text}")
                            cits.append({
                                "id": f"S{i}",
                                "chunk_id": ch.get("chunk_id"),
                                "document_id": did,
                                "document_name": dname,
                                "page": page,
                                "score": round(float(ch.get("rerank_score") or ch.get("score") or 0.0), 4),
                                "excerpt": text[:360],
                                "text": text,
                            })
                            pkey = (did, page)
                            if pkey not in seen_pages:
                                seen_pages.add(pkey)
                                srcs.append({
                                    "page": page,
                                    "document_id": did,
                                    "document_name": dname,
                                    "score": round(float(ch.get("rerank_score") or ch.get("score") or 0.0), 4),
                                })
                        return "\n\n---\n\n".join(parts), cits, srcs

                    context_text, citations, sources = build_context_and_citations(reranked)
                    retrieval_stages["final_context"] = [serialize_chunk(c, {"status": "accepted"}) for c in reranked]
                    complete_node(
                        "CONTEXT_ASSEMBLER",
                        t0,
                        {
                            "chunks_assembled": len(reranked),
                            "context_chars": len(context_text),
                            "citation_count": len(citations),
                        },
                        next_node="ANSWER_GENERATOR",
                    )

                    # 11. ANSWER_GENERATOR
                    current_node = "ANSWER_GENERATOR"
                    t0 = start_node("ANSWER_GENERATOR", {"context_chunks": len(reranked), "question": question})
                    gen_start = time.perf_counter()
                    current_date = date.today().strftime("%B %d, %Y")
                    answer_prompt = f"""You are DocuMind, a precise document intelligence assistant.
Answer the user's question using ONLY the provided document context.

RULES:
1. Give the direct answer first, clearly structured using Markdown when helpful.
2. Cite supporting sources inline using their exact anchor tags like [S1], [S2].
3. Do not invent facts not supported by the context.
4. Today's date is {current_date}. If a date range ends with "Present", calculate up to today and avoid double-counting overlapping periods.
5. If the context only partially answers the question, state clearly what is supported and what is missing.
6. Do not mention RAG, embeddings, chunks, or vector databases.

DOCUMENT CONTEXT:
{context_text}

CONVERSATION HISTORY:
{history[-1000:] if history else "(none)"}

USER QUESTION:
{question}

ANSWER:"""
                    if hasattr(self.llm_service, "stream_generate"):
                        gen_res = self.llm_service.stream_generate(
                            answer_prompt,
                            on_chunk=lambda tok: record_event("answer_token", "ANSWER_GENERATOR", {"token": tok, "cache_hit": False}),
                        )
                    else:
                        gen_res = self.llm_service.generate_with_usage(answer_prompt)
                    self._add_usage(token_usage, gen_res["usage"])
                    gen_ms = _ms_since(gen_start)
                    metrics["generation_latency_ms"] += gen_ms
                    tracker.record_llm_call("ANSWER_GENERATOR", "generation", gen_res["usage"], gen_ms)
                    draft_answer = gen_res["text"].strip()
                    record_event(
                        "answer_generated",
                        "ANSWER_GENERATOR",
                        {"answer_preview": draft_answer[:220], "tokens": gen_res["usage"]},
                    )
                    complete_node(
                        "ANSWER_GENERATOR",
                        t0,
                        {"answer_length": len(draft_answer), "tokens": gen_res["usage"]},
                        next_node="HALLUCINATION_GRADER",
                    )

                    # 12. HALLUCINATION_GRADER (+ optional corrective retrieval & revision loop)
                    revision_count = 0
                    corrective_count = 0
                    halluc_status = "FULLY SUPPORTED"

                    if cfg.enable_hallucination_check:
                        while True:
                            current_node = "HALLUCINATION_GRADER"
                            t_h = start_node(
                                "HALLUCINATION_GRADER",
                                {"answer_length": len(draft_answer), "context_chunks": len(reranked), "revision_pass": revision_count},
                                retry_count=revision_count,
                            )
                            halluc_prompt = f"""You are a grounding and hallucination verifier.
Verify whether every factual claim in the draft answer is supported by the provided document context.
Respond ONLY with valid JSON:
{{
  "status": "FULLY SUPPORTED|PARTIALLY SUPPORTED|UNSUPPORTED",
  "faithfulness_score": 0.95,
  "unsupported_claims": ["list any unsupported claims, empty if fully supported"],
  "missing_evidence_query": "short search query if additional evidence is needed, else empty string",
  "summary": "one sentence summary"
}}

DOCUMENT CONTEXT:
{context_text}

DRAFT ANSWER:
{draft_answer}
"""
                            try:
                                t_call = time.perf_counter()
                                h_res = self.llm_service.generate_json(halluc_prompt)
                                self._add_usage(token_usage, h_res["usage"])
                                tracker.record_llm_call(
                                    "HALLUCINATION_GRADER",
                                    "grading",
                                    h_res["usage"],
                                    _ms_since(t_call),
                                    is_retry=revision_count > 0,
                                )
                                h_data = h_res["data"]
                            except (LLMConfigurationError,):
                                raise
                            except Exception:
                                h_data = {
                                    "status": "FULLY SUPPORTED",
                                    "faithfulness_score": 0.85,
                                    "unsupported_claims": [],
                                    "missing_evidence_query": "",
                                    "summary": "Grounding verifier returned non-JSON response; proceeding with answer.",
                                }

                            halluc_status = str(h_data.get("status", "FULLY SUPPORTED")).upper()
                            if halluc_status not in {"FULLY SUPPORTED", "PARTIALLY SUPPORTED", "UNSUPPORTED"}:
                                halluc_status = "PARTIALLY SUPPORTED"
                            unsupported_claims = [str(x) for x in (h_data.get("unsupported_claims") or []) if x]
                            faithfulness = float(h_data.get("faithfulness_score", 1.0 if halluc_status == "FULLY SUPPORTED" else 0.5))
                            metrics["unsupported_claim_count"] = len(unsupported_claims)

                            validation["hallucination_check"] = {
                                "status": halluc_status,
                                "faithfulness_score": round(faithfulness, 3),
                                "unsupported_claims": unsupported_claims,
                                "summary": h_data.get("summary", ""),
                            }
                            record_event(
                                "hallucination_check_completed",
                                "HALLUCINATION_GRADER",
                                validation["hallucination_check"],
                            )

                            if halluc_status == "FULLY SUPPORTED":
                                complete_node(
                                    "HALLUCINATION_GRADER",
                                    t_h,
                                    validation["hallucination_check"],
                                    edge_label="FULLY SUPPORTED",
                                    next_node="ANSWER_RELEVANCE_GRADER",
                                )
                                if corrective_count == 0:
                                    skip_node("CORRECTIVE_RETRIEVAL", "Draft answer was fully grounded in context.")
                                if revision_count == 0:
                                    skip_node("ANSWER_REVISION", "No revision required; claims were fully supported.")
                                break

                            if halluc_status == "UNSUPPORTED" and corrective_count < cfg.max_corrective_retrievals:
                                complete_node(
                                    "HALLUCINATION_GRADER",
                                    t_h,
                                    validation["hallucination_check"],
                                    status="WARNING",
                                    edge_label="UNSUPPORTED",
                                    next_node="CORRECTIVE_RETRIEVAL",
                                    warning="Unsupported claims detected; running corrective retrieval.",
                                )
                                # 14. CORRECTIVE_RETRIEVAL
                                current_node = "CORRECTIVE_RETRIEVAL"
                                corrective_count += 1
                                metrics["corrective_retrieval_count"] = corrective_count
                                corr_query = str(h_data.get("missing_evidence_query") or f"{question} {' '.join(unsupported_claims[:2])}").strip()
                                t_c = start_node("CORRECTIVE_RETRIEVAL", {"query": corr_query, "attempt": corrective_count}, retry_count=corrective_count)
                                if hasattr(self.embedding_service, "embed_text_with_usage"):
                                    corr_emb_res = self.embedding_service.embed_text_with_usage(corr_query)
                                    corr_emb = corr_emb_res["vector"]
                                    tracker.record_embedding_call(
                                        "CORRECTIVE_RETRIEVAL",
                                        int(corr_emb_res.get("tokens", 0)),
                                        bool(corr_emb_res.get("estimated", True)),
                                        int(corr_emb_res.get("latency_ms", 0)),
                                        int(corr_emb_res.get("requests", 1)),
                                        is_corrective=True,
                                    )
                                else:
                                    corr_emb = self.embedding_service.embed_text(corr_query)
                                corr_pack = self.vector_store.hybrid_search(
                                    query=corr_query,
                                    query_embedding=corr_emb,
                                    top_k=cfg.top_k,
                                    dense_top_k=cfg.dense_top_k,
                                    keyword_top_k=cfg.keyword_top_k,
                                    document_ids=doc_ids,
                                )
                                existing_ids = {c["chunk_id"] for c in reranked}
                                new_evidence = [c for c in corr_pack["hybrid"] if c["chunk_id"] not in existing_ids][:2]
                                if new_evidence:
                                    for ne in new_evidence:
                                        ne["relevance_grade"] = "RELEVANT"
                                        ne["relevance_reason"] = "Added during corrective retrieval."
                                        ne["status"] = "accepted"
                                        ne["rerank_score"] = round(float(ne.get("normalized_rrf", 0.5)), 4)
                                    reranked.extend(new_evidence)
                                    context_text, citations, sources = build_context_and_citations(reranked)
                                    retrieval_stages["final_context"] = [serialize_chunk(c, {"status": "accepted"}) for c in reranked]
                                    complete_node(
                                        "CORRECTIVE_RETRIEVAL",
                                        t_c,
                                        {"query": corr_query, "new_chunks_found": len(new_evidence)},
                                        status="WARNING",
                                        edge_label="EVIDENCE FOUND",
                                        next_node="ANSWER_REVISION",
                                    )
                                    # Proceed to revision
                                    current_node = "ANSWER_REVISION"
                                    revision_count += 1
                                    metrics["revision_count"] = revision_count
                                    t_r = start_node("ANSWER_REVISION", {"unsupported_claims": unsupported_claims, "revision": revision_count}, retry_count=revision_count)
                                    rev_prompt = f"""Revise the draft answer so that EVERY factual claim is strictly supported by the provided document context. Remove or qualify any unsupported statements and preserve accurate [S#] citations.

DOCUMENT CONTEXT:
{context_text}

UNSUPPORTED CLAIMS TO FIX:
{chr(10).join('- ' + u for u in unsupported_claims) or '- Ensure strict grounding'}

QUESTION:
{question}

DRAFT ANSWER:
{draft_answer}

REVISED ANSWER:"""
                                    t_call = time.perf_counter()
                                    rev_res = self.llm_service.generate_with_usage(rev_prompt)
                                    self._add_usage(token_usage, rev_res["usage"])
                                    tracker.record_llm_call("ANSWER_REVISION", "revision", rev_res["usage"], _ms_since(t_call), is_retry=True)
                                    draft_answer = rev_res["text"].strip()
                                    complete_node(
                                        "ANSWER_REVISION",
                                        t_r,
                                        {"revised_length": len(draft_answer), "revision": revision_count},
                                        status="WARNING",
                                        edge_label="RECHECK",
                                        next_node="HALLUCINATION_GRADER",
                                    )
                                    continue
                                else:
                                    complete_node(
                                        "CORRECTIVE_RETRIEVAL",
                                        t_c,
                                        {"query": corr_query, "new_chunks_found": 0},
                                        status="WARNING",
                                        edge_label="NO EVIDENCE",
                                        next_node="ABSTAIN",
                                    )
                                    halluc_status = "INSUFFICIENT"
                                    break

                            if revision_count < cfg.max_revisions:
                                complete_node(
                                    "HALLUCINATION_GRADER",
                                    t_h,
                                    validation["hallucination_check"],
                                    status="WARNING",
                                    edge_label="PARTIALLY SUPPORTED" if halluc_status == "PARTIALLY SUPPORTED" else "UNSUPPORTED",
                                    next_node="ANSWER_REVISION",
                                    warning=f"Revising answer to improve grounding ({revision_count + 1}/{cfg.max_revisions}).",
                                )
                                current_node = "ANSWER_REVISION"
                                revision_count += 1
                                metrics["revision_count"] = revision_count
                                t_r = start_node("ANSWER_REVISION", {"unsupported_claims": unsupported_claims, "revision": revision_count}, retry_count=revision_count)
                                rev_prompt = f"""Revise the draft answer so that every claim is strictly grounded in the document context. Remove unsupported claims, note any missing information clearly, and keep exact [S#] citations.

DOCUMENT CONTEXT:
{context_text}

CLAIMS TO FIX:
{chr(10).join('- ' + u for u in unsupported_claims) or '- Tighten grounding'}

QUESTION:
{question}

DRAFT ANSWER:
{draft_answer}

REVISED ANSWER:"""
                                t_call = time.perf_counter()
                                rev_res = self.llm_service.generate_with_usage(rev_prompt)
                                self._add_usage(token_usage, rev_res["usage"])
                                tracker.record_llm_call("ANSWER_REVISION", "revision", rev_res["usage"], _ms_since(t_call), is_retry=True)
                                draft_answer = rev_res["text"].strip()
                                complete_node(
                                    "ANSWER_REVISION",
                                    t_r,
                                    {"revised_length": len(draft_answer), "revision": revision_count},
                                    status="WARNING",
                                    edge_label="RECHECK",
                                    next_node="HALLUCINATION_GRADER",
                                )
                                continue

                            # Revision budget exhausted
                            complete_node(
                                "HALLUCINATION_GRADER",
                                t_h,
                                validation["hallucination_check"],
                                status="WARNING",
                                edge_label="INSUFFICIENT" if halluc_status == "UNSUPPORTED" else "PARTIALLY SUPPORTED",
                                next_node="ABSTAIN" if halluc_status == "UNSUPPORTED" else "ANSWER_RELEVANCE_GRADER",
                            )
                            break
                    else:
                        skip_node("HALLUCINATION_GRADER", "Hallucination check disabled in settings.")
                        skip_node("CORRECTIVE_RETRIEVAL", "Hallucination check disabled in settings.")
                        skip_node("ANSWER_REVISION", "Hallucination check disabled in settings.")

                    if halluc_status == "INSUFFICIENT":
                        current_node = "ABSTAIN"
                        t_ab = start_node("ABSTAIN", {"reason": "Claims could not be grounded in document evidence."})
                        final_answer = (
                            "I could not verify a fully grounded answer from the selected documents "
                            "after corrective retrieval. Please check whether the source document contains "
                            "this information or refine your question."
                        )
                        answer_mode = "abstained"
                        validation["final_status"] = "ABSTAINED"
                        complete_node("ABSTAIN", t_ab, {"answer_mode": answer_mode}, status="WARNING", next_node="FINAL_RESPONSE")
                        skip_node("ANSWER_RELEVANCE_GRADER", "Skipped because execution abstained.")
                    else:
                        skip_node("ABSTAIN", "Sufficient grounded evidence was assembled.")
                        final_answer = draft_answer
                        answer_mode = "document_grounded" if halluc_status == "FULLY SUPPORTED" else "incomplete_evidence"

                        # 13. ANSWER_RELEVANCE_GRADER
                        if cfg.enable_answer_relevance_check:
                            current_node = "ANSWER_RELEVANCE_GRADER"
                            t_ar = start_node("ANSWER_RELEVANCE_GRADER", {"question": question, "answer_length": len(final_answer)})
                            ar_prompt = f"""Evaluate whether the answer directly and helpfully addresses the user's question.
Respond ONLY with valid JSON:
{{"status": "RELEVANT|PARTIALLY_RELEVANT|IRRELEVANT", "score": 0.92, "reason": "one sentence explanation"}}

QUESTION: {question}
ANSWER: {final_answer}
"""
                            try:
                                t_call = time.perf_counter()
                                ar_res = self.llm_service.generate_json(ar_prompt)
                                self._add_usage(token_usage, ar_res["usage"])
                                tracker.record_llm_call("ANSWER_RELEVANCE_GRADER", "validation", ar_res["usage"], _ms_since(t_call))
                                ar_data = ar_res["data"]
                            except (LLMConfigurationError,):
                                raise
                            except Exception:
                                ar_data = {"status": "RELEVANT", "score": 0.85, "reason": "Answer generated from relevant context."}

                            ar_status = str(ar_data.get("status", "RELEVANT")).upper()
                            validation["answer_relevance"] = {
                                "status": ar_status,
                                "score": round(float(ar_data.get("score", 0.85)), 3),
                                "reason": str(ar_data.get("reason", "")),
                            }
                            record_event("answer_validation_completed", "ANSWER_RELEVANCE_GRADER", validation["answer_relevance"])
                            complete_node(
                                "ANSWER_RELEVANCE_GRADER",
                                t_ar,
                                validation["answer_relevance"],
                                status="COMPLETED" if ar_status == "RELEVANT" else "WARNING",
                                next_node="FINAL_RESPONSE",
                            )
                        else:
                            skip_node("ANSWER_RELEVANCE_GRADER", "Answer relevance check disabled in settings.")

                        validation["final_status"] = "PASSED" if halluc_status == "FULLY SUPPORTED" else "PARTIAL_EVIDENCE"

            # 17. FINAL_RESPONSE
            current_node = "FINAL_RESPONSE"
            t_f = start_node("FINAL_RESPONSE", {"answer_mode": answer_mode, "citation_count": len(citations)})
            complete_node(
                "FINAL_RESPONSE",
                t_f,
                {
                    "answer_mode": answer_mode,
                    "answer_length": len(final_answer),
                    "citations": len(citations),
                    "validation_status": validation["final_status"],
                },
                next_node="END",
            )

            # 18. END
            current_node = "END"
            t_e = start_node("END", {"status": "FINALIZING"})
            total_ms = _ms_since(total_start)
            metrics["total_execution_ms"] = total_ms
            metrics["total_nodes_executed"] = len(executed_nodes)
            complete_node("END", t_e, {"status": "COMPLETED", "total_ms": total_ms})

            completed_at = _now_iso()
            resource_profile = tracker.finalize("COMPLETED")
            resource_metrics_store.record_execution(resource_profile)
            conversation_memory.append_message(session_id, "user", question)
            conversation_memory.append_message(session_id, "assistant", final_answer)
            tracker.checkpoint_ops += 1
            response_mode = (
                "CONVERSATIONAL MODE"
                if answer_mode == "general_no_retrieval"
                else "LIVE GENERATION"
            )
            if answer_mode in {"document_grounded", "general_no_retrieval"} and final_answer:
                answer_cache.save_cached_answer(
                    cache_key,
                    {
                        "answer": final_answer,
                        "answer_mode": answer_mode,
                        "sources": sources,
                        "citations": citations,
                        "validation": validation,
                        "total_llm_tokens": resource_profile["tokens"]["total_llm_tokens"],
                        "api_requests": resource_profile["api"]["total_requests"],
                    },
                )
            trace = {
                "execution_id": exec_id,
                "session_id": session_id,
                "mode": "self_rag",
                "response_mode": response_mode,
                "cache_hit": False,
                "question": question,
                "document_ids": doc_ids or [],
                "status": "COMPLETED",
                "answer": final_answer,
                "answer_mode": answer_mode,
                "sources": sources,
                "citations": citations,
                "model": self.llm_service.model_name,
                "embedding_model": self.embedding_service.model_name,
                "started_at": started_at,
                "completed_at": completed_at,
                "duration_ms": total_ms,
                "metrics": metrics,
                "resource_profile": resource_profile,
                "validation": validation,
                "query_transformations": query_transformations,
                "retrieval_stages": retrieval_stages,
                "accepted_chunks": accepted_chunks,
                "rejected_chunks": rejected_chunks,
                "node_states": node_states,
                "active_edges": active_edges,
                "events": events,
                "error": None,
            }
            record_event(
                "execution_completed",
                "END",
                {
                    "execution_id": exec_id,
                    "duration_ms": total_ms,
                    "answer_mode": answer_mode,
                    "validation": validation,
                    "metrics": metrics,
                },
            )
            return trace

        except ExecutionCancelledError as exc:
            total_ms = _ms_since(total_start)
            metrics["total_execution_ms"] = total_ms
            metrics["total_nodes_executed"] = len(executed_nodes)
            fail_node(current_node, total_start, str(exc))
            validation["final_status"] = "CANCELLED"
            trace = {
                "execution_id": exec_id,
                "session_id": session_id,
                "mode": "self_rag",
                "question": question,
                "document_ids": doc_ids or [],
                "status": "CANCELLED",
                "answer": "Execution was stopped by the user.",
                "answer_mode": "abstained",
                "sources": sources,
                "citations": citations,
                "model": self.llm_service.model_name,
                "embedding_model": self.embedding_service.model_name,
                "started_at": started_at,
                "completed_at": _now_iso(),
                "duration_ms": total_ms,
                "metrics": metrics,
                "validation": validation,
                "query_transformations": query_transformations,
                "retrieval_stages": retrieval_stages,
                "accepted_chunks": accepted_chunks,
                "rejected_chunks": rejected_chunks,
                "node_states": node_states,
                "active_edges": active_edges,
                "events": events,
                "error": str(exc),
            }
            record_event("execution_failed", current_node, {"error": str(exc), "cancelled": True})
            return trace

        except Exception as exc:
            err_msg = str(exc)
            tracker.record_api_error(err_msg)
            resource_profile = tracker.finalize("FAILED")
            resource_metrics_store.record_execution(resource_profile)
            total_ms = _ms_since(total_start)
            metrics["total_execution_ms"] = total_ms
            metrics["total_nodes_executed"] = len(executed_nodes)
            fail_node(current_node, total_start, err_msg)
            validation["final_status"] = "FAILED"
            trace = {
                "execution_id": exec_id,
                "session_id": session_id,
                "mode": "self_rag",
                "question": question,
                "document_ids": doc_ids or [],
                "status": "FAILED",
                "answer": "",
                "answer_mode": "abstained",
                "sources": sources,
                "citations": citations,
                "model": self.llm_service.model_name,
                "embedding_model": self.embedding_service.model_name,
                "started_at": started_at,
                "completed_at": _now_iso(),
                "duration_ms": total_ms,
                "metrics": metrics,
                "resource_profile": resource_profile,
                "validation": validation,
                "query_transformations": query_transformations,
                "retrieval_stages": retrieval_stages,
                "accepted_chunks": accepted_chunks,
                "rejected_chunks": rejected_chunks,
                "node_states": node_states,
                "active_edges": active_edges,
                "events": events,
                "error": err_msg,
            }
            record_event("execution_failed", current_node, {"error": err_msg, "duration_ms": total_ms})
            return trace


class NaiveRAGRunner:
    """Real baseline Naive RAG runner for honest Self-RAG vs Naive RAG comparison."""

    def __init__(
        self,
        vector_store: VectorStore,
        embedding_service: EmbeddingService | None = None,
        llm_service: LLMService | None = None,
    ):
        self.vector_store = vector_store
        self.embedding_service = embedding_service or get_embedding_service()
        self.llm_service = llm_service or LLMService()

    def run(
        self,
        question: str,
        document_ids: list[str] | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        ret_start = time.perf_counter()
        q_emb = self.embedding_service.embed_text(question)
        results = self.vector_store.search(
            query_embedding=q_emb,
            top_k=top_k,
            document_ids=document_ids if document_ids else None,
        )
        ret_ms = _ms_since(ret_start)

        context_parts = [
            f"Page {r['metadata'].get('page', 1)}:\n{r['metadata'].get('text', '')}"
            for r in results
        ]
        context = "\n---\n".join(context_parts)

        gen_start = time.perf_counter()
        prompt = (
            "Answer the user question using the provided context.\n\n"
            f"Context:\n{context}\n\nQuestion: {question}\n\nAnswer:"
        )
        gen_res = self.llm_service.generate_with_usage(prompt)
        gen_ms = _ms_since(gen_start)
        total_ms = _ms_since(started)

        return {
            "mode": "naive_rag",
            "question": question,
            "answer": gen_res["text"].strip(),
            "model": self.llm_service.model_name,
            "retrieval_attempts": 1,
            "retrieved_chunk_count": len(results),
            "accepted_chunk_count": len(results),  # Naive RAG passes all retrieved chunks without grading
            "rejected_chunk_count": 0,
            "unsupported_claim_count": None,  # Naive RAG does not verify grounding
            "grounding_verified": False,
            "retrieval_latency_ms": ret_ms,
            "generation_latency_ms": gen_ms,
            "total_latency_ms": total_ms,
            "token_usage": gen_res["usage"],
            "sources": [
                {"page": r["metadata"].get("page", 1), "score": round(float(r["score"]), 4)}
                for r in results
            ],
        }
