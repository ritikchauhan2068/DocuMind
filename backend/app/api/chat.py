from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.core.session import session_store
from app.core.vector import vector_store
from app.services.rag import RAGService


router = APIRouter(
    prefix="/chat",
    tags=["Chat"],
)


rag_service = RAGService(
    vector_store=vector_store
)


# =========================
# REQUEST MODELS
# =========================

class SessionRequest(BaseModel):
    document_id: str


class ChatRequest(BaseModel):
    session_id: str
    question: str


# =========================
# CREATE SESSION
# =========================

@router.post("/session")
def create_session(
    request: SessionRequest,
):

    session_id = str(uuid4())

    session = session_store.create(
        session_id=session_id,
        document_id=request.document_id,
    )

    return {
        "session_id": session.session_id,
        "document_id": session.document_id,
    }


# =========================
# CHAT
# =========================

@router.post("")
def chat(
    request: ChatRequest,
):

    # Get the actual session
    session = session_store.get(
        request.session_id
    )

    if session is None:

        raise HTTPException(
            status_code=404,
            detail="Chat session not found.",
        )


    # Build conversation history
    history = "\n".join(
        f"{message.role}: {message.content}"
        for message in session.messages
    )


    # Ask RAG
    result = rag_service.answer(
        question=request.question,
        document_id=session.document_id,
        history=history,
        top_k=5,
    )


    # Save user message
    session_store.add_message(
        session_id=request.session_id,
        role="user",
        content=request.question,
    )


    # Save assistant message
    session_store.add_message(
        session_id=request.session_id,
        role="assistant",
        content=result["answer"],
    )


    return {
        "session_id": request.session_id,
        "answer": result["answer"],
        "sources": result.get(
            "sources",
            []
        ),
    }