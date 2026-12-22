from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.core.vector import vector_store
from app.services.document_store import document_store
from app.services.evaluation_store import evaluation_store
from app.services.self_rag_graph import SelfRAGPipeline

router = APIRouter(prefix="/evaluations", tags=["Evaluations"])
_pipeline = SelfRAGPipeline(vector_store=vector_store)


class EvalItem(BaseModel):
    question: str
    expected_answer: str = ""
    relevant_pages: list[int] = []


class CreateDatasetRequest(BaseModel):
    name: str
    description: str = ""
    document_ids: list[str] = []
    items: list[EvalItem] = []


class RunEvaluationRequest(BaseModel):
    dataset_id: str


@router.get("/datasets")
def list_datasets():
    return {"datasets": evaluation_store.list_datasets()}


@router.post("/datasets")
def create_dataset(req: CreateDatasetRequest):
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Dataset name is required.")
    if not req.items:
        raise HTTPException(status_code=400, detail="Add at least one test question.")
    ds = evaluation_store.create_dataset(
        name=req.name.strip(),
        description=req.description.strip(),
        document_ids=req.document_ids,
        items=[item.model_dump() for item in req.items],
    )
    return ds


@router.delete("/datasets/{dataset_id}")
def delete_dataset(dataset_id: str):
    if not evaluation_store.delete_dataset(dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return {"deleted": True, "id": dataset_id}


@router.get("/runs")
def list_runs():
    return {"runs": evaluation_store.list_runs()}


@router.post("/run")
def run_evaluation(req: RunEvaluationRequest):
    ds = evaluation_store.get_dataset(req.dataset_id)
    if ds is None:
        raise HTTPException(status_code=404, detail="Dataset not found.")

    doc_names = {d["id"]: d.get("filename") or d["id"] for d in document_store.list()}
    results: list[dict[str, Any]] = []
    faithfulness_scores: list[float] = []
    relevancy_scores: list[float] = []
    precisions: list[float] = []
    recalls: list[float] = []
    ret_latencies: list[int] = []
    gen_latencies: list[int] = []
    tot_latencies: list[int] = []
    total_tokens = 0

    for idx, item in enumerate(ds["items"]):
        question = item["question"]
        expected_pages = set(item.get("relevant_pages") or [])
        trace = _pipeline.run(
            question=question,
            session_id=f"eval_{req.dataset_id}",
            document_ids=ds.get("document_ids") or None,
            document_names=doc_names,
        )
        m = trace.get("metrics") or {}
        v = trace.get("validation") or {}

        accepted = trace.get("accepted_chunks") or []
        retrieved = (trace.get("retrieval_stages") or {}).get("hybrid") or []
        retrieved_pages = {int(c.get("page", -1)) for c in retrieved}
        accepted_pages = {int(c.get("page", -1)) for c in accepted}

        # Honest context precision/recall derived from actual pages when expected_pages provided
        if expected_pages:
            hit_count = len(retrieved_pages & expected_pages)
            ctx_precision = round(hit_count / max(len(retrieved_pages), 1), 3) if retrieved_pages else 0.0
            ctx_recall = round(hit_count / len(expected_pages), 3)
            precisions.append(ctx_precision)
            recalls.append(ctx_recall)
        else:
            ctx_precision = (
                round(len(accepted) / len(retrieved), 3)
                if retrieved else None
            )
            ctx_recall = None
            if ctx_precision is not None:
                precisions.append(ctx_precision)

        hc = v.get("hallucination_check") or {}
        ar = v.get("answer_relevance") or {}
        f_score = hc.get("faithfulness_score")
        r_score = ar.get("score")
        if isinstance(f_score, (int, float)):
            faithfulness_scores.append(float(f_score))
        if isinstance(r_score, (int, float)):
            relevancy_scores.append(float(r_score))

        ret_latencies.append(int(m.get("retrieval_latency_ms", 0)))
        gen_latencies.append(int(m.get("generation_latency_ms", 0)))
        tot_latencies.append(int(m.get("total_execution_ms", 0)))
        tok = int((m.get("token_usage") or {}).get("total_tokens", 0))
        total_tokens += tok

        results.append({
            "index": idx + 1,
            "question": question,
            "expected_answer": item.get("expected_answer", ""),
            "answer": trace.get("answer", ""),
            "status": trace.get("status"),
            "execution_id": trace.get("execution_id"),
            "context_precision": ctx_precision,
            "context_recall": ctx_recall,
            "faithfulness": f_score,
            "answer_relevancy": r_score,
            "retrieval_latency_ms": m.get("retrieval_latency_ms", 0),
            "generation_latency_ms": m.get("generation_latency_ms", 0),
            "total_latency_ms": m.get("total_execution_ms", 0),
            "total_tokens": tok,
            "accepted_pages": sorted(accepted_pages),
            "error": trace.get("error"),
        })

    def avg(arr: list[float] | list[int]) -> float | None:
        return round(sum(arr) / len(arr), 3) if arr else None

    run = {
        "id": f"evalrun_{uuid4().hex[:8]}",
        "dataset_id": ds["id"],
        "dataset_name": ds["name"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "item_count": len(results),
        "summary": {
            "context_precision": avg(precisions),
            "context_recall": avg(recalls),
            "faithfulness": avg(faithfulness_scores),
            "answer_relevancy": avg(relevancy_scores),
            "avg_retrieval_latency_ms": avg(ret_latencies),
            "avg_generation_latency_ms": avg(gen_latencies),
            "avg_total_latency_ms": avg(tot_latencies),
            "total_tokens": total_tokens,
        },
        "results": results,
    }
    evaluation_store.save_run(run)
    return run
