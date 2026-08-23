from pathlib import Path 
from uuid import uuid4
from app.services.parser import extract_text_from_pdf
from fastapi import APIRouter , File, UploadFile, HTTPException
from app.services.document_processer import DocumentProcessor
from app.core.vector import vector_store

router= APIRouter(
    prefix="/documents",
    tags=["Documents"],
)

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

document_processor = DocumentProcessor(
    vector_store=vector_store
)

@router.post("/upload")
async def upload_document(file: UploadFile = File(...)):
    if file.content_type != "application/pdf":
        raise HTTPException(
            status_code=400,
            detail="Only PDF files are allowed.",
        )
    document_id = str(uuid4())

    file_path = UPLOAD_DIR / f"{document_id}.pdf"

    content= await file.read()
    file_path.write_bytes(content)

    try:
        processing_result=(document_processor.process(file_path=file_path,document_id=document_id,))
    except ValueError as exc:
        file_path.unlink(missing_ok=True)

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )


    return {
        "document_id": document_id,
        "filename": file.filename,
        "status": "processed",
        "pages": processing_result["pages"],
        "chunks": processing_result["chunks"],
    }
@router.get("/{document_id}/text")
def get_document_text(document_id: str):
    file_path = Path("uploads") / f"{document_id}.pdf"

    if not file_path.exists():
        raise HTTPException(
            status_code=404,
            detail="Document not found.",
        )

    pages = extract_text_from_pdf(file_path)

    return {
        "document_id": document_id,
        "pages": pages,
    }
