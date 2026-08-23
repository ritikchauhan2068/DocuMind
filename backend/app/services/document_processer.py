from pathlib import Path

from app.services.parser import extract_text_from_pdf
from app.services.chunk import chunk_pages
from app.services.embedding import EmbeddingService
from app.services.vector_store import VectorStore


class DocumentProcessor:

    def __init__(self, vector_store: VectorStore):
        self.vector_store = vector_store
        self.embedding_service = EmbeddingService()

    def process(self, file_path: Path,document_id: str,):

        pages = extract_text_from_pdf(file_path)

        chunks = chunk_pages(pages)

        if not chunks:
            raise ValueError(
                "No text could be extracted from the PDF."
            )

        texts = [
            chunk["text"]
            for chunk in chunks
        ]

        embeddings = (
            self.embedding_service.embed_texts(texts)
        )

        metadata = [
            {
                "document_id": document_id,
                "page": chunk["page"],
                "text": chunk["text"],
            }
            for chunk in chunks
        ]

        self.vector_store.add(
            embeddings=embeddings,
            metadata=metadata,
        )

        return {
            "pages": len(pages),
            "chunks": len(chunks),
        }