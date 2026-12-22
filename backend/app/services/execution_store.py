import json
import threading
from pathlib import Path
from typing import Any

MAX_STORED_EXECUTIONS = 100


class ExecutionStore:
    def __init__(self, storage_dir: str = "storage"):
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.path = self.storage_dir / "executions.json"
        self._lock = threading.RLock()
        self.executions: list[dict[str, Any]] = self._load()

    def _load(self) -> list[dict[str, Any]]:
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                return data if isinstance(data, list) else []
            except Exception:
                return []
        return []

    def _save(self) -> None:
        self.path.write_text(
            json.dumps(self.executions, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def save_execution(self, trace: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            exec_id = trace.get("execution_id")
            self.executions = [e for e in self.executions if e.get("execution_id") != exec_id]
            self.executions.insert(0, trace)
            if len(self.executions) > MAX_STORED_EXECUTIONS:
                self.executions = self.executions[:MAX_STORED_EXECUTIONS]
            self._save()
            return trace

    def list(self, session_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            items = self.executions
            if session_id:
                items = [e for e in items if e.get("session_id") == session_id]
            # Return compact summaries for list view
            result = []
            for e in items[:limit]:
                result.append(
                    {
                        "execution_id": e.get("execution_id"),
                        "session_id": e.get("session_id"),
                        "question": e.get("question"),
                        "document_ids": e.get("document_ids", []),
                        "mode": e.get("mode", "self_rag"),
                        "status": e.get("status"),
                        "answer_mode": e.get("answer_mode"),
                        "model": e.get("model"),
                        "started_at": e.get("started_at"),
                        "completed_at": e.get("completed_at"),
                        "duration_ms": e.get("duration_ms"),
                        "metrics": e.get("metrics", {}),
                        "validation": e.get("validation", {}),
                        "error": e.get("error"),
                    }
                )
            return result

    def get(self, execution_id: str) -> dict[str, Any] | None:
        with self._lock:
            for e in self.executions:
                if e.get("execution_id") == execution_id:
                    return e
            return None

    def delete(self, execution_id: str) -> bool:
        with self._lock:
            before = len(self.executions)
            self.executions = [e for e in self.executions if e.get("execution_id") != execution_id]
            if len(self.executions) != before:
                self._save()
                return True
            return False


execution_store = ExecutionStore()
