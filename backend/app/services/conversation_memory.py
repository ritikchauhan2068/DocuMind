import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

DEFAULT_MEMORY_TTL_SECONDS = 10 * 24 * 60 * 60  # 10 days


class ConversationMemoryService:
    """
    Persistent SQLite-backed conversation memory & LangGraph-style checkpoint store
    isolated by thread_id with 10-day TTL cleanup.
    """

    def __init__(
        self,
        db_path: str = "storage/conversation_memory.db",
        ttl_seconds: int = DEFAULT_MEMORY_TTL_SECONDS,
    ):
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
                CREATE TABLE IF NOT EXISTS conversation_state (
                    thread_id TEXT PRIMARY KEY,
                    user_profile_json TEXT NOT NULL,
                    messages_json TEXT NOT NULL,
                    workflow_state_json TEXT NOT NULL,
                    updated_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                )
                """
            )
            conn.commit()

    def get_state(self, thread_id: str) -> dict[str, Any]:
        now = time.time()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                """
                SELECT user_profile_json, messages_json, workflow_state_json, expires_at
                FROM conversation_state
                WHERE thread_id = ?
                """,
                (thread_id,),
            ).fetchone()
            if not row:
                return {"thread_id": thread_id, "user_profile": {}, "messages": [], "workflow_state": {}}
            profile_json, msgs_json, wf_json, expires_at = row
            if expires_at <= now:
                conn.execute("DELETE FROM conversation_state WHERE thread_id = ?", (thread_id,))
                conn.commit()
                return {"thread_id": thread_id, "user_profile": {}, "messages": [], "workflow_state": {}}
            return {
                "thread_id": thread_id,
                "user_profile": json.loads(profile_json),
                "messages": json.loads(msgs_json),
                "workflow_state": json.loads(wf_json),
            }

    def save_state(
        self,
        thread_id: str,
        user_profile: dict[str, Any] | None = None,
        messages: list[dict[str, str]] | None = None,
        workflow_state: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        current = self.get_state(thread_id)
        merged_profile = dict(current["user_profile"])
        if user_profile:
            for k, v in user_profile.items():
                if isinstance(v, list) and isinstance(merged_profile.get(k), list):
                    merged_profile[k] = list(dict.fromkeys([*merged_profile[k], *v]))
                elif v not in (None, "", []):
                    merged_profile[k] = v

        next_messages = messages if messages is not None else current["messages"]
        next_wf = workflow_state if workflow_state is not None else current["workflow_state"]

        now = time.time()
        expires_at = now + self.ttl_seconds
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO conversation_state (
                    thread_id, user_profile_json, messages_json, workflow_state_json, updated_at, expires_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(thread_id) DO UPDATE SET
                    user_profile_json = excluded.user_profile_json,
                    messages_json = excluded.messages_json,
                    workflow_state_json = excluded.workflow_state_json,
                    updated_at = excluded.updated_at,
                    expires_at = excluded.expires_at
                """,
                (
                    thread_id,
                    json.dumps(merged_profile, ensure_ascii=False),
                    json.dumps(next_messages[-40:], ensure_ascii=False),
                    json.dumps(next_wf, ensure_ascii=False),
                    now,
                    expires_at,
                ),
            )
            conn.commit()
        return {
            "thread_id": thread_id,
            "user_profile": merged_profile,
            "messages": next_messages[-40:],
            "workflow_state": next_wf,
        }

    def append_message(self, thread_id: str, role: str, content: str) -> None:
        state = self.get_state(thread_id)
        msgs = list(state["messages"])
        msgs.append({"role": role, "content": content})
        self.save_state(thread_id=thread_id, messages=msgs)

    def cleanup_expired(self) -> int:
        now = time.time()
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM conversation_state WHERE expires_at <= ?", (now,))
            conn.commit()
            return cur.rowcount


conversation_memory = ConversationMemoryService()
