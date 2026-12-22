import json
import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from pydantic import BaseModel, Field

load_dotenv()

STORAGE_DIR = Path("storage")
STORAGE_DIR.mkdir(parents=True, exist_ok=True)
SETTINGS_PATH = STORAGE_DIR / "settings.json"

AVAILABLE_MODELS = [
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
]

EMBEDDING_PROVIDER_OPTIONS = {
    "gemini": {
        "label": "Google Gemini Embeddings API",
        "models": [
            {"id": "gemini-embedding-001", "dimension": 768, "label": "gemini-embedding-001 (768-dim)"},
            {"id": "gemini-embedding-001", "dimension": 1536, "label": "gemini-embedding-001 (1536-dim)"},
        ],
        "default_model": "gemini-embedding-001",
        "default_dimension": 768,
        "env_hint": "GOOGLE_API_KEY or GEMINI_API_KEY",
    },
    "nvidia": {
        "label": "NVIDIA NIM Embeddings API",
        "models": [
            {"id": "nvidia/nv-embedqa-e5-v5", "dimension": 1024, "label": "nvidia/nv-embedqa-e5-v5 (1024-dim)"},
            {"id": "nvidia/llama-3.2-nv-embedqa-1b-v2", "dimension": 2048, "label": "nvidia/llama-3.2-nv-embedqa-1b-v2 (2048-dim)"},
        ],
        "default_model": "nvidia/nv-embedqa-e5-v5",
        "default_dimension": 1024,
        "env_hint": "NVIDIA_API_KEY",
    },
}

DEFAULT_EMBEDDING_MODELS = {
    "gemini": "gemini-embedding-001",
    "nvidia": "nvidia/nv-embedqa-e5-v5",
}

DEFAULT_EMBEDDING_DIMENSIONS = {
    "gemini-embedding-001": 768,
    "nvidia/nv-embedqa-e5-v5": 1024,
    "nvidia/llama-3.2-nv-embedqa-1b-v2": 2048,
}


def get_gemini_api_key() -> str | None:
    return os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or None


def get_nvidia_api_key() -> str | None:
    return os.getenv("NVIDIA_API_KEY") or None


def is_gemini_configured() -> bool:
    return bool(get_gemini_api_key())


def is_nvidia_configured() -> bool:
    return bool(get_nvidia_api_key())


def _default_embedding_provider() -> str:
    env_provider = (os.getenv("EMBEDDING_PROVIDER") or "").strip().lower()
    if env_provider in EMBEDDING_PROVIDER_OPTIONS:
        return env_provider
    if is_nvidia_configured() and not is_gemini_configured():
        return "nvidia"
    return "gemini"


def _default_embedding_model() -> str:
    env_model = (os.getenv("EMBEDDING_MODEL") or "").strip()
    if env_model:
        return env_model
    return DEFAULT_EMBEDDING_MODELS[_default_embedding_provider()]


def _default_embedding_dimension() -> int:
    env_dim = (os.getenv("EMBEDDING_DIMENSION") or "").strip()
    if env_dim.isdigit():
        return int(env_dim)
    return DEFAULT_EMBEDDING_DIMENSIONS.get(_default_embedding_model(), 768)


class PlatformConfig(BaseModel):
    llm_provider: str = "Google Gemini"
    llm_model: str = Field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-3.5-flash"))
    embedding_provider: str = Field(default_factory=_default_embedding_provider)
    embedding_model: str = Field(default_factory=_default_embedding_model)
    embedding_dimension: int = Field(default_factory=_default_embedding_dimension)
    vector_db: str = "FAISS (IndexFlatIP + Cosine)"
    top_k: int = 6
    dense_top_k: int = 6
    keyword_top_k: int = 6
    rerank_top_k: int = 4
    max_rewrites: int = 2
    max_revisions: int = 2
    max_corrective_retrievals: int = 1
    similarity_threshold: float = 0.25
    chunk_size: int = 1000
    chunk_overlap: int = 200
    enable_hallucination_check: bool = True
    enable_answer_relevance_check: bool = True
    temperature: float = 0.0


class ConfigUpdateRequest(BaseModel):
    llm_model: str | None = None
    embedding_provider: str | None = None
    embedding_model: str | None = None
    embedding_dimension: int | None = Field(default=None, ge=128, le=4096)
    top_k: int | None = Field(default=None, ge=1, le=20)
    dense_top_k: int | None = Field(default=None, ge=1, le=20)
    keyword_top_k: int | None = Field(default=None, ge=1, le=20)
    rerank_top_k: int | None = Field(default=None, ge=1, le=20)
    max_rewrites: int | None = Field(default=None, ge=0, le=5)
    max_revisions: int | None = Field(default=None, ge=0, le=5)
    max_corrective_retrievals: int | None = Field(default=None, ge=0, le=3)
    similarity_threshold: float | None = Field(default=None, ge=0.0, le=1.0)
    chunk_size: int | None = Field(default=None, ge=200, le=4000)
    chunk_overlap: int | None = Field(default=None, ge=0, le=1000)
    enable_hallucination_check: bool | None = None
    enable_answer_relevance_check: bool | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=1.0)


class ConfigManager:
    def __init__(self, path: Path = SETTINGS_PATH):
        self.path = path
        self.config = self._load()

    def _load(self) -> PlatformConfig:
        if self.path.exists():
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
                # Seamlessly migrate legacy MiniLM configs to lightweight API embeddings
                if "MiniLM" in str(raw.get("embedding_model", "")):
                    raw["embedding_provider"] = _default_embedding_provider()
                    raw["embedding_model"] = _default_embedding_model()
                    raw["embedding_dimension"] = _default_embedding_dimension()
                return PlatformConfig(**raw)
            except Exception:
                pass
        return PlatformConfig()

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(
            json.dumps(self.config.model_dump(), indent=2),
            encoding="utf-8",
        )

    def get(self) -> PlatformConfig:
        return self.config

    def update(self, patch: ConfigUpdateRequest) -> PlatformConfig:
        updates = patch.model_dump(exclude_none=True)
        data = self.config.model_dump()

        if "embedding_provider" in updates:
            prov = str(updates["embedding_provider"]).strip().lower()
            if prov not in EMBEDDING_PROVIDER_OPTIONS:
                raise ValueError(f"Unsupported embedding provider '{prov}'. Choose: gemini, nvidia.")
            updates["embedding_provider"] = prov
            if "embedding_model" not in updates:
                updates["embedding_model"] = EMBEDDING_PROVIDER_OPTIONS[prov]["default_model"]
            if "embedding_dimension" not in updates:
                updates["embedding_dimension"] = EMBEDDING_PROVIDER_OPTIONS[prov]["default_dimension"]

        data.update(updates)
        if data["chunk_overlap"] >= data["chunk_size"]:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        self.config = PlatformConfig(**data)
        self._save()
        return self.config

    def public_dict(self) -> dict[str, Any]:
        data = self.config.model_dump()
        data["api_key_configured"] = is_gemini_configured()
        data["nvidia_api_key_configured"] = is_nvidia_configured()
        data["embedding_api_key_configured"] = (
            is_nvidia_configured() if self.config.embedding_provider == "nvidia" else is_gemini_configured()
        )
        data["available_models"] = AVAILABLE_MODELS
        data["available_embedding_providers"] = EMBEDDING_PROVIDER_OPTIONS
        return data


config_manager = ConfigManager()
