import time
from collections.abc import Callable
from pathlib import Path

from app.core.config import config_manager
from app.services.chunk import chunk_pages
from app.services.embedding import EmbeddingService, get_embedding_service
from app.services.parser import extract_text_from_file
from app.services.resource_monitor import get_system_snapshot, resource_metrics_store
from app.services.vector_store import VectorStore


class DocumentProcessor:

    def __init__(
        self,
        vector_store: VectorStore,
        embedding_service: EmbeddingService | None = None,
    ):
        self.vector_store = vector_store
        self.embedding_service = embedding_service or get_embedding_service()

    def process(
        self,
        file_path: Path,
        document_id: str,
        filename: str | None = None,
        file_ext: str | None = None,
        knowledge_base_id: str = "default",
        on_stage: Callable[[str], None] | None = None,
    ) -> dict:
        cfg = config_manager.get()
        t_start = time.perf_counter()
        snap_before = get_system_snapshot()

        if on_stage:
            on_stage("PROCESSING")
        pages = extract_text_from_file(file_path, file_ext=file_ext)

        if on_stage:
            on_stage("CHUNKING")
        chunks = chunk_pages(
            pages,
            chunk_size=cfg.chunk_size,
            overlap=cfg.chunk_overlap,
        )

        if not chunks:
            raise ValueError(
                "No text could be extracted from the uploaded file."
            )

        texts = [chunk["text"] for chunk in chunks]

        if on_stage:
            on_stage("EMBEDDING")
        if hasattr(self.embedding_service, "embed_texts_with_usage"):
            emb_res = self.embedding_service.embed_texts_with_usage(texts)
            embeddings = emb_res["vectors"]
            emb_tokens = int(emb_res.get("tokens", 0))
            emb_estimated = bool(emb_res.get("estimated", True))
            emb_ms = int(emb_res.get("latency_ms", 0))
            emb_requests = int(emb_res.get("requests", 1))
        else:
            t_emb = time.perf_counter()
            embeddings = self.embedding_service.embed_texts(texts)
            emb_ms = max(0, int((time.perf_counter() - t_emb) * 1000))
            emb_tokens = 0
            emb_estimated = True
            emb_requests = 1

        if on_stage:
            on_stage("INDEXING")
        t_idx = time.perf_counter()
        metadata = [
            {
                "document_id": document_id,
                "filename": filename or file_path.name,
                "knowledge_base_id": knowledge_base_id,
                "page": chunk["page"],
                "text": chunk["text"],
                "chunk_index": idx,
            }
            for idx, chunk in enumerate(chunks)
        ]

        self.vector_store.add(
            embeddings=embeddings,
            metadata=metadata,
        )
        idx_ms = max(0, int((time.perf_counter() - t_idx) * 1000))
        snap_after = get_system_snapshot()
        total_ms = max(0, int((time.perf_counter() - t_start) * 1000))

        resource_metrics_store.record_indexing({
            "timestamp": snap_after["timestamp"],
            "document_id": document_id,
            "filename": filename or file_path.name,
            "pages": len(pages),
            "chunks": len(chunks),
            "embedding_model": self.embedding_service.model_name,
            "embedding_tokens": emb_tokens,
            "embedding_tokens_estimated": emb_estimated,
            "embedding_latency_ms": emb_ms,
            "indexing_latency_ms": idx_ms,
            "total_latency_ms": total_ms,
            "api_requests": emb_requests,
            "memory_before_mb": snap_before["process_rss_mb"],
            "memory_after_mb": snap_after["process_rss_mb"],
            "memory_delta_mb": round(snap_after["process_rss_mb"] - snap_before["process_rss_mb"], 2),
            "process_cpu_percent": snap_after["process_cpu_percent"],
        })

        if on_stage:
            on_stage("READY")

        return {
            "pages": len(pages),
            "chunks": len(chunks),
            "embedding_model": self.embedding_service.model_name,
        }
