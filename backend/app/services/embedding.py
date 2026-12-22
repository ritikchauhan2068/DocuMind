import threading
import time
from typing import Any

import httpx

from app.core.config import (
    config_manager,
    get_gemini_api_key,
    get_nvidia_api_key,
)
from app.services.resource_monitor import estimate_tokens_from_text

NVIDIA_EMBEDDINGS_URL = "https://integrate.api.nvidia.com/v1/embeddings"
GEMINI_BATCH_SIZE = 100
NVIDIA_BATCH_SIZE = 64

DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001"

_singleton_lock = threading.Lock()
_singleton_instance: "EmbeddingService | None" = None


class EmbeddingConfigurationError(RuntimeError):
    """Raised when the active embedding provider API key is missing or invalid."""


class EmbeddingService:
    """
    Lightweight API-based embedding service (zero PyTorch / SentenceTransformers).
    Fits comfortably inside Render 512 MB / serverless deployments.

    Supported providers:
    - "gemini": Google Gemini Embeddings API (`gemini-embedding-001`, Matryoshka truncated to e.g. 768 dims)
    - "nvidia": NVIDIA NIM Embeddings API (`nvidia/nv-embedqa-e5-v5`, `nvidia/llama-3.2-nv-embedqa-1b-v2`)
    """

    def __init__(
        self,
        provider: str | None = None,
        model_name: str | None = None,
        dimension: int | None = None,
        timeout: float = 45.0,
    ):
        self._explicit_provider = provider
        self._explicit_model = model_name
        self._explicit_dimension = dimension
        self.timeout = timeout
        self._gemini_client: Any = None
        self._gemini_client_key: tuple[str, str] | None = None

    @property
    def provider(self) -> str:
        if self._explicit_provider:
            return self._explicit_provider.lower()
        return config_manager.get().embedding_provider.lower()

    @property
    def model_name(self) -> str:
        if self._explicit_model:
            return self._explicit_model
        return config_manager.get().embedding_model

    @property
    def dimension(self) -> int:
        if self._explicit_dimension is not None:
            return self._explicit_dimension
        return config_manager.get().embedding_dimension

    # -------------------------
    # Public API
    # -------------------------

    def embed_text(self, text: str) -> list[float]:
        if not text:
            return [0.0] * self.dimension
        if self.provider == "nvidia":
            return self._embed_nvidia([text], input_type="query")[0]
        return self._embed_gemini_query(text)

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        if self.provider == "nvidia":
            return self._embed_nvidia(texts, input_type="passage")
        return self._embed_gemini_documents(texts)

    def embed_text_with_usage(self, text: str) -> dict[str, Any]:
        t0 = time.perf_counter()
        if not text:
            return {
                "vector": [0.0] * self.dimension,
                "tokens": 0,
                "estimated": False,
                "latency_ms": 0,
                "requests": 0,
            }
        if self.provider == "nvidia":
            res = self._embed_nvidia_with_usage([text], input_type="query")
            return {
                "vector": res["vectors"][0],
                "tokens": res["tokens"],
                "estimated": res["estimated"],
                "latency_ms": max(0, int((time.perf_counter() - t0) * 1000)),
                "requests": res["requests"],
            }
        vec = self._embed_gemini_query(text)
        return {
            "vector": vec,
            "tokens": estimate_tokens_from_text(text),
            "estimated": True,
            "latency_ms": max(0, int((time.perf_counter() - t0) * 1000)),
            "requests": 1,
        }

    def embed_texts_with_usage(self, texts: list[str]) -> dict[str, Any]:
        t0 = time.perf_counter()
        if not texts:
            return {"vectors": [], "tokens": 0, "estimated": False, "latency_ms": 0, "requests": 0}
        if self.provider == "nvidia":
            res = self._embed_nvidia_with_usage(texts, input_type="passage")
            res["latency_ms"] = max(0, int((time.perf_counter() - t0) * 1000))
            return res
        vecs = self._embed_gemini_documents(texts)
        est_tokens = sum(estimate_tokens_from_text(t) for t in texts)
        batches = max(1, (len(texts) + GEMINI_BATCH_SIZE - 1) // GEMINI_BATCH_SIZE)
        return {
            "vectors": vecs,
            "tokens": est_tokens,
            "estimated": True,
            "latency_ms": max(0, int((time.perf_counter() - t0) * 1000)),
            "requests": batches,
        }

    # -------------------------
    # Google Gemini Embeddings
    # -------------------------

    def _get_gemini_embedder(self):
        api_key = get_gemini_api_key()
        if not api_key:
            raise EmbeddingConfigurationError(
                "Google Gemini API key is not configured for embeddings. "
                "Set GOOGLE_API_KEY (or GEMINI_API_KEY) in backend/.env, "
                "or switch EMBEDDING_PROVIDER=nvidia with NVIDIA_API_KEY."
            )
        model = self.model_name
        key_tuple = (model, api_key[:4] + str(len(api_key)))
        if self._gemini_client is None or self._gemini_client_key != key_tuple:
            from langchain_google_genai import GoogleGenerativeAIEmbeddings

            self._gemini_client = GoogleGenerativeAIEmbeddings(
                model=model,
                google_api_key=api_key,
            )
            self._gemini_client_key = key_tuple
        return self._gemini_client

    def _embed_gemini_query(self, text: str) -> list[float]:
        embedder = self._get_gemini_embedder()
        dim = self.dimension
        return embedder.embed_query(
            text,
            task_type="RETRIEVAL_QUERY",
            output_dimensionality=dim,
        )

    def _embed_gemini_documents(self, texts: list[str]) -> list[list[float]]:
        embedder = self._get_gemini_embedder()
        dim = self.dimension
        return embedder.embed_documents(
            texts,
            batch_size=GEMINI_BATCH_SIZE,
            task_type="RETRIEVAL_DOCUMENT",
            output_dimensionality=dim,
        )

    # -------------------------
    # NVIDIA NIM Embeddings
    # -------------------------

    def _embed_nvidia(self, texts: list[str], input_type: str = "passage") -> list[list[float]]:
        return self._embed_nvidia_with_usage(texts, input_type=input_type)["vectors"]

    def _embed_nvidia_with_usage(self, texts: list[str], input_type: str = "passage") -> dict[str, Any]:
        api_key = get_nvidia_api_key()
        if not api_key:
            raise EmbeddingConfigurationError(
                "NVIDIA API key is not configured for embeddings. "
                "Set NVIDIA_API_KEY in backend/.env, or switch Embedding Provider to Google Gemini in Settings."
            )

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        all_vectors: list[list[float]] = []
        total_tokens = 0
        estimated = False
        requests = 0

        with httpx.Client(timeout=self.timeout) as client:
            for start in range(0, len(texts), NVIDIA_BATCH_SIZE):
                batch = texts[start : start + NVIDIA_BATCH_SIZE]
                payload: dict[str, Any] = {
                    "input": batch,
                    "model": self.model_name,
                    "input_type": input_type,
                    "encoding_format": "float",
                }
                response = client.post(NVIDIA_EMBEDDINGS_URL, headers=headers, json=payload)
                requests += 1
                if response.status_code >= 400:
                    raise RuntimeError(
                        f"NVIDIA Embeddings API error ({response.status_code}): {response.text[:300]}"
                    )
                body = response.json()
                items = sorted(body.get("data", []), key=lambda x: x.get("index", 0))
                if len(items) != len(batch):
                    raise RuntimeError(
                        f"NVIDIA Embeddings API returned {len(items)} vectors for {len(batch)} inputs."
                    )
                all_vectors.extend([item["embedding"] for item in items])
                usage = body.get("usage") or {}
                if isinstance(usage.get("total_tokens"), int):
                    total_tokens += int(usage["total_tokens"])
                elif isinstance(usage.get("prompt_tokens"), int):
                    total_tokens += int(usage["prompt_tokens"])
                else:
                    estimated = True
                    total_tokens += sum(estimate_tokens_from_text(t) for t in batch)

        return {
            "vectors": all_vectors,
            "tokens": total_tokens,
            "estimated": estimated,
            "requests": requests,
        }


def get_embedding_service() -> EmbeddingService:
    global _singleton_instance
    if _singleton_instance is None:
        with _singleton_lock:
            if _singleton_instance is None:
                _singleton_instance = EmbeddingService()
    return _singleton_instance
