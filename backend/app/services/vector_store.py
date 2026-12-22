import json
import math
import re
import threading
from collections import Counter
from pathlib import Path
from typing import Any

import faiss
import numpy as np

TOKEN_PATTERN = re.compile(r"[a-zA-Z0-9]+")
STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
    "has", "have", "he", "in", "is", "it", "its", "of", "on", "that", "the",
    "to", "was", "were", "will", "with", "what", "when", "where", "which",
    "who", "whom", "why", "how", "can", "could", "would", "should", "do",
    "does", "did", "this", "these", "those", "there", "their", "they", "my",
    "your", "our", "me", "you", "i", "about", "into", "over", "after", "before",
}


def tokenize(text: str) -> list[str]:
    tokens = [t.lower() for t in TOKEN_PATTERN.findall(text)]
    filtered = [t for t in tokens if t not in STOPWORDS and len(t) > 1]
    return filtered or tokens


class VectorStore:

    def __init__(
        self,
        dimension: int,
        storage_dir: str = "storage",
    ):
        self.dimension = dimension
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.storage_dir / "faiss.index"
        self.metadata_path = self.storage_dir / "metadata.json"
        self._lock = threading.RLock()
        self.index = self._load_index()
        self.metadata: list[dict[str, Any]] = self._load_metadata()

    # -------------------------
    # Load / Save
    # -------------------------

    def _load_index(self):
        if self.index_path.exists():
            return faiss.read_index(str(self.index_path))
        return faiss.IndexFlatIP(self.dimension)

    def _load_metadata(self) -> list[dict[str, Any]]:
        if self.metadata_path.exists():
            with open(self.metadata_path, "r", encoding="utf-8") as file:
                data = json.load(file)
                return data if isinstance(data, list) else []
        return []

    def _save(self) -> None:
        faiss.write_index(self.index, str(self.index_path))
        with open(self.metadata_path, "w", encoding="utf-8") as file:
            json.dump(self.metadata, file, ensure_ascii=False, indent=2)

    # -------------------------
    # Add / Delete
    # -------------------------

    def add(
        self,
        embeddings: list[list[float]],
        metadata: list[dict[str, Any]],
    ) -> None:
        if not embeddings or not metadata:
            return
        with self._lock:
            vectors = np.array(embeddings, dtype="float32")
            if vectors.ndim == 1:
                vectors = vectors.reshape(1, -1)
            vec_dim = int(vectors.shape[1])
            if self.index.d != vec_dim:
                if self.index.ntotal == 0:
                    self.dimension = vec_dim
                    self.index = faiss.IndexFlatIP(vec_dim)
                else:
                    raise ValueError(
                        f"Embedding dimension mismatch: existing FAISS index uses {self.index.d}-dim vectors, "
                        f"but the active embedding model returned {vec_dim}-dim vectors. "
                        "Delete existing documents or switch back to the previous embedding model."
                    )
            faiss.normalize_L2(vectors)
            start_idx = len(self.metadata)
            enriched = []
            for offset, item in enumerate(metadata):
                copy = dict(item)
                copy.setdefault("chunk_id", f"{copy.get('document_id', 'doc')}_{start_idx + offset}")
                copy.setdefault("chunk_index", offset)
                enriched.append(copy)
            self.index.add(vectors)
            self.metadata.extend(enriched)
            self._save()

    def delete_document(self, document_id: str) -> int:
        with self._lock:
            keep_indices = [
                i for i, meta in enumerate(self.metadata)
                if meta.get("document_id") != document_id
            ]
            removed_count = len(self.metadata) - len(keep_indices)
            if removed_count == 0:
                return 0

            new_index = faiss.IndexFlatIP(self.index.d)
            if keep_indices:
                reconstructed = np.vstack([
                    self.index.reconstruct(i) for i in keep_indices
                ]).astype("float32")
                faiss.normalize_L2(reconstructed)
                new_index.add(reconstructed)

            self.index = new_index
            self.metadata = [self.metadata[i] for i in keep_indices]
            self._save()
            return removed_count

    def count_chunks(self, document_id: str | None = None) -> int:
        with self._lock:
            if document_id is None:
                return len(self.metadata)
            return sum(1 for m in self.metadata if m.get("document_id") == document_id)

    def get_chunks(self, document_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if document_id is None:
                return list(self.metadata)
            return [m for m in self.metadata if m.get("document_id") == document_id]

    # -------------------------
    # Filtering helper
    # -------------------------

    def _matches_filter(
        self,
        metadata: dict[str, Any],
        document_id: str | None = None,
        document_ids: list[str] | None = None,
    ) -> bool:
        doc_id = metadata.get("document_id")
        if document_ids is not None:
            return doc_id in document_ids
        if document_id is not None:
            return doc_id == document_id
        return True

    # -------------------------
    # Dense Search (FAISS)
    # -------------------------

    def search(
        self,
        query_embedding: list[float],
        top_k: int = 5,
        document_id: str | None = None,
        document_ids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        with self._lock:
            if self.index.ntotal == 0 or not self.metadata:
                return []

            query_vector = np.array([query_embedding], dtype="float32")
            if int(query_vector.shape[1]) != self.index.d:
                raise ValueError(
                    f"Embedding dimension mismatch: stored index uses {self.index.d}-dim vectors, "
                    f"but query embedding is {query_vector.shape[1]}-dim. "
                    "Switch back to the embedding model used during indexing or re-upload your documents."
                )
            faiss.normalize_L2(query_vector)
            search_k = self.index.ntotal
            scores, indices = self.index.search(query_vector, search_k)

            results: list[dict[str, Any]] = []
            for rank_idx, (score, index) in enumerate(zip(scores[0], indices[0])):
                if index == -1 or index >= len(self.metadata):
                    continue
                metadata = self.metadata[index]
                if not self._matches_filter(metadata, document_id=document_id, document_ids=document_ids):
                    continue
                results.append(
                    {
                        "score": float(score),
                        "dense_score": float(score),
                        "dense_rank": len(results) + 1,
                        "chunk_id": metadata.get("chunk_id", f"idx_{index}"),
                        "metadata": metadata,
                        "retrieval_method": "dense",
                    }
                )
                if len(results) >= top_k:
                    break
            return results

    # -------------------------
    # Keyword Search (BM25)
    # -------------------------

    def keyword_search(
        self,
        query: str,
        top_k: int = 6,
        document_id: str | None = None,
        document_ids: list[str] | None = None,
        k1: float = 1.5,
        b: float = 0.75,
    ) -> list[dict[str, Any]]:
        query_tokens = tokenize(query)
        if not query_tokens:
            return []

        with self._lock:
            candidates = [
                (idx, meta)
                for idx, meta in enumerate(self.metadata)
                if self._matches_filter(meta, document_id=document_id, document_ids=document_ids)
            ]

        if not candidates:
            return []

        doc_tokens = [tokenize(meta.get("text", "")) for _, meta in candidates]
        doc_freqs: Counter[str] = Counter()
        for tokens in doc_tokens:
            for token in set(tokens):
                doc_freqs[token] += 1

        n_docs = len(candidates)
        avg_dl = sum(len(t) for t in doc_tokens) / max(n_docs, 1)

        scored: list[dict[str, Any]] = []
        for (orig_idx, meta), tokens in zip(candidates, doc_tokens):
            if not tokens:
                continue
            tf_map = Counter(tokens)
            dl = len(tokens)
            score = 0.0
            for qt in query_tokens:
                tf = tf_map.get(qt, 0)
                if tf == 0:
                    continue
                df = doc_freqs.get(qt, 0)
                idf = math.log((n_docs - df + 0.5) / (df + 0.5) + 1.0)
                denom = tf + k1 * (1.0 - b + b * (dl / max(avg_dl, 1e-6)))
                score += idf * ((tf * (k1 + 1.0)) / denom)
            if score > 0:
                scored.append(
                    {
                        "score": float(score),
                        "keyword_score": float(score),
                        "chunk_id": meta.get("chunk_id", f"idx_{orig_idx}"),
                        "metadata": meta,
                        "retrieval_method": "keyword",
                    }
                )

        scored.sort(key=lambda item: item["keyword_score"], reverse=True)
        top = scored[:top_k]
        for rank, item in enumerate(top, start=1):
            item["keyword_rank"] = rank
        return top

    # -------------------------
    # Hybrid Search (RRF)
    # -------------------------

    def hybrid_search(
        self,
        query: str,
        query_embedding: list[float],
        top_k: int = 6,
        dense_top_k: int = 6,
        keyword_top_k: int = 6,
        document_id: str | None = None,
        document_ids: list[str] | None = None,
        rrf_k: int = 60,
    ) -> dict[str, list[dict[str, Any]]]:
        dense_results = self.search(
            query_embedding=query_embedding,
            top_k=dense_top_k,
            document_id=document_id,
            document_ids=document_ids,
        )
        keyword_results = self.keyword_search(
            query=query,
            top_k=keyword_top_k,
            document_id=document_id,
            document_ids=document_ids,
        )

        merged: dict[str, dict[str, Any]] = {}
        for item in dense_results:
            cid = item["chunk_id"]
            merged[cid] = {
                "chunk_id": cid,
                "metadata": item["metadata"],
                "dense_score": item["dense_score"],
                "dense_rank": item["dense_rank"],
                "keyword_score": 0.0,
                "keyword_rank": None,
                "rrf_score": 1.0 / (rrf_k + item["dense_rank"]),
                "retrieval_method": "dense",
            }

        for item in keyword_results:
            cid = item["chunk_id"]
            if cid in merged:
                merged[cid]["keyword_score"] = item["keyword_score"]
                merged[cid]["keyword_rank"] = item["keyword_rank"]
                merged[cid]["rrf_score"] += 1.0 / (rrf_k + item["keyword_rank"])
                merged[cid]["retrieval_method"] = "hybrid"
            else:
                merged[cid] = {
                    "chunk_id": cid,
                    "metadata": item["metadata"],
                    "dense_score": 0.0,
                    "dense_rank": None,
                    "keyword_score": item["keyword_score"],
                    "keyword_rank": item["keyword_rank"],
                    "rrf_score": 1.0 / (rrf_k + item["keyword_rank"]),
                    "retrieval_method": "keyword",
                }

        hybrid_list = list(merged.values())
        max_rrf = max((h["rrf_score"] for h in hybrid_list), default=1.0)
        for item in hybrid_list:
            item["score"] = float(item["rrf_score"])
            item["normalized_rrf"] = float(item["rrf_score"] / max_rrf) if max_rrf > 0 else 0.0

        hybrid_list.sort(
            key=lambda item: (item["rrf_score"], item["dense_score"], item["keyword_score"]),
            reverse=True,
        )
        hybrid_top = hybrid_list[:top_k]
        for rank, item in enumerate(hybrid_top, start=1):
            item["hybrid_rank"] = rank

        return {
            "dense": dense_results,
            "keyword": keyword_results,
            "hybrid": hybrid_top,
        }
