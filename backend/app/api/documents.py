from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel

from app.core.config import config_manager
from app.core.vector import vector_store
from app.services.document_processer import DocumentProcessor
from app.services.document_store import DEFAULT_KB_ID, document_store
from app.services.parser import extract_text_from_file

router = APIRouter(
    prefix="/documents",
    tags=["Documents"],
)

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md"}
MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB

document_processor = DocumentProcessor(
    vector_store=vector_store
)


def _find_uploaded_file(document_id: str) -> Path | None:
    for ext in ALLOWED_EXTENSIONS:
        candidate = UPLOAD_DIR / f"{document_id}{ext}"
        if candidate.exists():
            return candidate
    return None


@router.get("")
def list_documents(knowledge_base_id: str | None = Query(default=None)):
    docs = document_store.list(knowledge_base_id=knowledge_base_id)
    return {"documents": docs}


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    knowledge_base_id: str = Form(default=DEFAULT_KB_ID),
):
    filename = file.filename or "document.pdf"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed formats: PDF, DOCX, TXT.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 50 MB size limit.")

    document_id = str(uuid4())
    file_path = UPLOAD_DIR / f"{document_id}{ext}"
    file_path.write_bytes(content)

    cfg = config_manager.get()
    document_store.upsert(
        {
            "id": document_id,
            "document_id": document_id,
            "filename": filename,
            "file_type": ext.lstrip(".").upper(),
            "file_ext": ext,
            "size_bytes": len(content),
            "status": "PROCESSING",
            "pages": 0,
            "chunks": 0,
            "embedding_model": cfg.embedding_model,
            "knowledge_base_id": knowledge_base_id or DEFAULT_KB_ID,
            "error": None,
        }
    )

    def on_stage(stage: str) -> None:
        document_store.update_status(document_id, stage)

    try:
        processing_result = document_processor.process(
            file_path=file_path,
            document_id=document_id,
            filename=filename,
            file_ext=ext,
            knowledge_base_id=knowledge_base_id or DEFAULT_KB_ID,
            on_stage=on_stage,
        )
    except ValueError as exc:
        file_path.unlink(missing_ok=True)
        document_store.update_status(document_id, "FAILED", error=str(exc))
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )
    except Exception as exc:
        file_path.unlink(missing_ok=True)
        document_store.update_status(document_id, "FAILED", error=str(exc))
        raise HTTPException(
            status_code=500,
            detail=f"Failed to process document: {exc}",
        )

    record = document_store.update_status(
        document_id,
        "READY",
        extra={
            "pages": processing_result["pages"],
            "chunks": processing_result["chunks"],
            "embedding_model": processing_result["embedding_model"],
        },
    )

    return {
        "document_id": document_id,
        "filename": filename,
        "file_type": ext.lstrip(".").upper(),
        "size_bytes": len(content),
        "status": "processed",
        "indexing_status": "READY",
        "pages": processing_result["pages"],
        "chunks": processing_result["chunks"],
        "embedding_model": processing_result["embedding_model"],
        "knowledge_base_id": knowledge_base_id or DEFAULT_KB_ID,
        "uploaded_at": record["uploaded_at"] if record else None,
    }


@router.get("/{document_id}/text")
def get_document_text(document_id: str):
    file_path = _find_uploaded_file(document_id)
    if file_path is None:
        raise HTTPException(
            status_code=404,
            detail="Document not found.",
        )

    pages = extract_text_from_file(file_path, file_ext=file_path.suffix)
    record = document_store.get(document_id)

    return {
        "document_id": document_id,
        "filename": record.get("filename") if record else file_path.name,
        "file_type": record.get("file_type") if record else file_path.suffix.lstrip(".").upper(),
        "pages": pages,
    }


@router.get("/{document_id}/chunks")
def get_document_chunks(document_id: str):
    chunks = vector_store.get_chunks(document_id=document_id)
    return {"document_id": document_id, "chunks": chunks, "count": len(chunks)}


@router.delete("/{document_id}")
def delete_document(document_id: str):
    file_path = _find_uploaded_file(document_id)
    if file_path:
        file_path.unlink(missing_ok=True)
    removed_chunks = vector_store.delete_document(document_id)
    removed_doc = document_store.delete(document_id)
    if not file_path and not removed_doc and removed_chunks == 0:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {
        "document_id": document_id,
        "deleted": True,
        "removed_chunks": removed_chunks,
    }


# Knowledge Bases router (co-located cleanly or mounted from main)
kb_router = APIRouter(
    prefix="/knowledge-bases",
    tags=["Knowledge Bases"],
)


class KnowledgeBaseCreateRequest(BaseModel):
    name: str
    description: str = ""


@kb_router.get("")
def list_knowledge_bases():
    return {"knowledge_bases": document_store.list_knowledge_bases()}


@kb_router.post("")
def create_knowledge_base(req: KnowledgeBaseCreateRequest):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Knowledge base name is required.")
    kb_id = f"kb_{uuid4().hex[:8]}"
    kb = document_store.create_knowledge_base(kb_id=kb_id, name=name, description=req.description.strip())
    return kb


@kb_router.delete("/{kb_id}")
def delete_knowledge_base(kb_id: str):
    ok = document_store.delete_knowledge_base(kb_id)
    if not ok:
        raise HTTPException(status_code=400, detail="Cannot delete default or unknown knowledge base.")
    return {"deleted": True, "id": kb_id}
