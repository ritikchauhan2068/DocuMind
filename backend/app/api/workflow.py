from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.api.chat import cancel_execution
from app.core.config import ConfigUpdateRequest, config_manager
from app.core.vector import vector_store
from app.services.document_store import document_store
from app.services.execution_store import execution_store
from app.services.self_rag_graph import (
    NaiveRAGRunner,
    SelfRAGPipeline,
    get_workflow_definition,
)

workflow_router = APIRouter(prefix="/workflow", tags=["Workflow"])
executions_router = APIRouter(prefix="/executions", tags=["Executions"])
settings_router = APIRouter(prefix="/settings", tags=["Settings"])
overview_router = APIRouter(prefix="/overview", tags=["Overview"])

_self_rag = SelfRAGPipeline(vector_store=vector_store)
_naive_rag = NaiveRAGRunner(vector_store=vector_store)


@workflow_router.get("/definition")
def workflow_definition():
    return get_workflow_definition()


class CompareRequest(BaseModel):
    question: str
    document_ids: list[str] | None = None
    session_id: str = "comparison"


@workflow_router.post("/compare")
def compare_rag_modes(req: CompareRequest):
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question is required.")

    doc_names = {d["id"]: d.get("filename") or d["id"] for d in document_store.list()}
    self_trace = _self_rag.run(
        question=question,
        session_id=req.session_id,
        document_ids=req.document_ids,
        document_names=doc_names,
    )
    execution_store.save_execution(self_trace)

    try:
        naive_result = _naive_rag.run(
            question=question,
            document_ids=req.document_ids,
            top_k=config_manager.get().top_k,
        )
    except Exception as exc:
        naive_result = {
            "mode": "naive_rag",
            "question": question,
            "error": str(exc),
            "answer": "",
            "retrieval_attempts": 0,
            "retrieved_chunk_count": 0,
            "accepted_chunk_count": 0,
            "rejected_chunk_count": 0,
            "unsupported_claim_count": None,
            "grounding_verified": False,
            "retrieval_latency_ms": 0,
            "generation_latency_ms": 0,
            "total_latency_ms": 0,
            "token_usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
        }

    return {
        "question": question,
        "self_rag": self_trace,
        "naive_rag": naive_result,
    }


@executions_router.get("")
def list_executions(
    session_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
):
    return {"executions": execution_store.list(session_id=session_id, limit=limit)}


@executions_router.get("/{execution_id}")
def get_execution(execution_id: str):
    trace = execution_store.get(execution_id)
    if trace is None:
        raise HTTPException(status_code=404, detail="Execution trace not found.")
    return trace


@executions_router.delete("/{execution_id}")
def delete_execution(execution_id: str):
    ok = execution_store.delete(execution_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Execution trace not found.")
    return {"deleted": True, "execution_id": execution_id}


@executions_router.post("/{execution_id}/cancel")
def cancel_running_execution(execution_id: str):
    cancelled = cancel_execution(execution_id)
    return {"execution_id": execution_id, "cancelled": cancelled}


@settings_router.get("")
def get_settings():
    return config_manager.public_dict()


@settings_router.patch("")
def update_settings(patch: ConfigUpdateRequest):
    try:
        config_manager.update(patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return config_manager.public_dict()


@overview_router.get("")
def get_overview():
    docs = document_store.list()
    execs = execution_store.list(limit=100)
    completed = [e for e in execs if e.get("status") == "COMPLETED"]
    failed = [e for e in execs if e.get("status") == "FAILED"]
    durations = [e["duration_ms"] for e in completed if isinstance(e.get("duration_ms"), (int, float))]
    avg_latency_ms = round(sum(durations) / len(durations)) if durations else None

    grounded_count = sum(
        1 for e in completed
        if (e.get("validation") or {}).get("final_status") == "PASSED"
    )
    grounding_rate = round((grounded_count / len(completed)) * 100, 1) if completed else None

    total_rewrites = sum(int((e.get("metrics") or {}).get("rewrite_count", 0)) for e in execs)
    total_tokens = sum(
        int(((e.get("metrics") or {}).get("token_usage") or {}).get("total_tokens", 0))
        for e in execs
    )

    return {
        "documents_count": len(docs),
        "ready_documents_count": sum(1 for d in docs if d.get("status") == "READY"),
        "total_chunks": vector_store.count_chunks(),
        "knowledge_bases_count": len(document_store.list_knowledge_bases()),
        "total_executions": len(execs),
        "completed_executions": len(completed),
        "failed_executions": len(failed),
        "avg_latency_ms": avg_latency_ms,
        "grounding_pass_rate": grounding_rate,
        "total_rewrites": total_rewrites,
        "total_tokens": total_tokens,
        "config": config_manager.public_dict(),
        "recent_executions": execs[:10],
    }
