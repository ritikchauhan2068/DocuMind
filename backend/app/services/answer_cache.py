import hashlib
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

DEFAULT_TTL_SECONDS = 10 * 24 * 60 * 60  # 10 days
PROMPT_VERSION = "v2.4"


def build_cache_key(
    question: str,
    thread_id: str,
    document_ids: list[str] | None = None,
    doc_versions: dict[str, str] | None = None,
    model: str = "",
    user_profile: dict[str, Any] | None = None,
    prompt_version: str = PROMPT_VERSION,
) -> str:
    """Build a deterministic cache key scoped to thread/user, documents, versions, and model."""
    normalized_q = " ".join(question.strip().lower().split())
    sorted_docs = sorted(document_ids or [])
    versions = {did: (doc_versions or {}).get(did, "") for did in sorted_docs}
    payload = {
        "q": normalized_q,
        "thread_id": thread_id,
        "docs": sorted_docs,
        "versions": versions,
        "model": model,
        "profile": user_profile or {},
        "prompt_version": prompt_version,
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class AnswerCacheService:
    """Persistent SQLite-backed 10-day answer cache."""

    def __init__(self, db_path: str = "storage/answer_cache.db", ttl_seconds: int = DEFAULT_TTL_SECONDS):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.ttl_seconds = ttl_seconds
        self._lock = threading.RLock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(str(self.db_path), check_same_thread=False)

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS answer_cache (
                    cache_key TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                )
                """
            )
            conn.commit()

    def get_cached_answer(self, cache_key: str) -> dict[str, Any] | None:
        now = time.time()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT payload_json, expires_at FROM answer_cache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            if not row:
                return None
            payload_json, expires_at = row
            if expires_at <= now:
                conn.execute("DELETE FROM answer_cache WHERE cache_key = ?", (cache_key,))
                conn.commit()
                return None
            return json.loads(payload_json)

    def save_cached_answer(
        self,
        cache_key: str,
        answer_payload: dict[str, Any],
        ttl_seconds: int | None = None,
    ) -> None:
        now = time.time()
        ttl = ttl_seconds if ttl_seconds is not None else self.ttl_seconds
        expires_at = now + ttl
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO answer_cache (cache_key, payload_json, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    created_at = excluded.created_at,
                    expires_at = excluded.expires_at
                """,
                (cache_key, json.dumps(answer_payload, ensure_ascii=False), now, expires_at),
            )
            conn.commit()

    def cleanup_expired(self) -> int:
        now = time.time()
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM answer_cache WHERE expires_at <= ?", (now,))
            conn.commit()
            return cur.rowcount


answer_cache = AnswerCacheService()
