import asyncio
import json
import threading
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.core.session import session_store
from app.core.vector import vector_store
from app.services.document_store import document_store
from app.services.execution_store import execution_store
from app.services.rag import RAGService
from app.services.self_rag_graph import SelfRAGPipeline

router = APIRouter(
    prefix="/chat",
    tags=["Chat"],
)

rag_service = RAGService(vector_store=vector_store)
self_rag_pipeline = SelfRAGPipeline(vector_store=vector_store)

# Per-execution cancellation events (isolated by execution_id)
_cancel_registry: dict[str, threading.Event] = {}
_cancel_lock = threading.Lock()


def register_cancel_event(execution_id: str) -> threading.Event:
    ev = threading.Event()
    with _cancel_lock:
        _cancel_registry[execution_id] = ev
    return ev


def cancel_execution(execution_id: str) -> bool:
    with _cancel_lock:
        ev = _cancel_registry.get(execution_id)
        if ev:
            ev.set()
            return True
    return False


def cleanup_cancel_event(execution_id: str) -> None:
    with _cancel_lock:
        _cancel_registry.pop(execution_id, None)


# =========================
# REQUEST MODELS
# =========================

class SessionRequest(BaseModel):
    document_id: str = ""


class ChatRequest(BaseModel):
    session_id: str
    question: str
    document_ids: list[str] | None = None
    knowledge_base_id: str | None = None


def _resolve_document_scope(
    session_document_id: str,
    document_ids: list[str] | None,
    knowledge_base_id: str | None,
) -> tuple[list[str] | None, dict[str, str]]:
    if document_ids:
        target_ids = list(dict.fromkeys([d for d in document_ids if d]))
    elif knowledge_base_id:
        kb_docs = document_store.list(knowledge_base_id=knowledge_base_id)
        target_ids = [d["id"] for d in kb_docs if d.get("status") == "READY"]
    elif session_document_id:
        target_ids = [session_document_id]
    else:
        target_ids = None

    names: dict[str, str] = {}
    for d in document_store.list():
        names[d["id"]] = d.get("filename") or d["id"]
    return target_ids, names


# =========================
# CREATE SESSION
# =========================

@router.post("/session")
def create_session(request: SessionRequest):
    session_id = str(uuid4())
    session = session_store.create(
        session_id=session_id,
        document_id=request.document_id or "",
    )
    return {
        "session_id": session.session_id,
        "document_id": session.document_id,
    }


@router.get("/session/{session_id}/messages")
def get_session_messages(session_id: str):
    session = session_store.get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Chat session not found.")
    return {
        "session_id": session.session_id,
        "document_id": session.document_id,
        "messages": [m.model_dump() for m in session.messages],
    }


# =========================
# LEGACY NON-STREAMING CHAT
# =========================

@router.post("")
def chat(request: ChatRequest):
    session = session_store.get(request.session_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail="Chat session not found.",
        )

    history = "\n".join(
        f"{message.role}: {message.content}"
        for message in session.messages
    )

    result = rag_service.answer(
        question=request.question,
        document_id=session.document_id or None,
        history=history,
        top_k=5,
    )

    session_store.add_message(
        session_id=request.session_id,
        role="user",
        content=request.question,
    )
    session_store.add_message(
        session_id=request.session_id,
        role="assistant",
        content=result["answer"],
    )

    return {
        "session_id": request.session_id,
        "answer": result["answer"],
        "sources": result.get("sources", []),
    }


# =========================
# LIVE SELF-RAG SSE STREAM
# =========================

@router.post("/stream")
async def chat_stream(request: ChatRequest):
    session = session_store.get(request.session_id)
    if session is None:
        # Auto-create session gracefully if missing only when document_ids supplied?
        # Keep strict 404 to preserve API contract.
        raise HTTPException(status_code=404, detail="Chat session not found.")

    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    history = "\n".join(
        f"{message.role}: {message.content}"
        for message in session.messages
    )

    target_doc_ids, doc_names = _resolve_document_scope(
        session_document_id=session.document_id,
        document_ids=request.document_ids,
        knowledge_base_id=request.knowledge_base_id,
    )

    execution_id = f"exec_{uuid4().hex[:12]}"
    cancel_event = register_cancel_event(execution_id)

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    def emit(event: dict[str, Any]) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, event)

    session_store.add_message(
        session_id=request.session_id,
        role="user",
        content=question,
    )

    def worker() -> None:
        try:
            trace = self_rag_pipeline.run(
                question=question,
                session_id=request.session_id,
                document_ids=target_doc_ids,
                document_names=doc_names,
                history=history,
                emit=emit,
                execution_id=execution_id,
                cancel_event=cancel_event,
            )
            execution_store.save_execution(trace)
            if trace.get("answer"):
                session_store.add_message(
                    session_id=request.session_id,
                    role="assistant",
                    content=trace["answer"],
                )
            loop.call_soon_threadsafe(
                queue.put_nowait,
                {
                    "execution_id": execution_id,
                    "event_type": "trace_snapshot",
                    "node": None,
                    "timestamp": trace.get("completed_at"),
                    "data": {
                        "trace": trace,
                    },
                },
            )
        finally:
            cleanup_cancel_event(execution_id)
            loop.call_soon_threadsafe(queue.put_nowait, None)

    threading.Thread(target=worker, daemon=True).start()

    async def event_generator():
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                payload = json.dumps(item, ensure_ascii=False)
                yield f"data: {payload}\n\n"
        except asyncio.CancelledError:
            cancel_execution(execution_id)
            raise

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
