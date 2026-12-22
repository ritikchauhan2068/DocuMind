import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class EvaluationStore:
    def __init__(self, storage_dir: str = "storage"):
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.datasets_path = self.storage_dir / "eval_datasets.json"
        self.runs_path = self.storage_dir / "eval_runs.json"
        self._lock = threading.RLock()
        self.datasets: list[dict[str, Any]] = self._load(self.datasets_path, [])
        self.runs: list[dict[str, Any]] = self._load(self.runs_path, [])

    def _load(self, path: Path, default: Any) -> Any:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                return default
        return default

    def _save_datasets(self) -> None:
        self.datasets_path.write_text(
            json.dumps(self.datasets, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _save_runs(self) -> None:
        self.runs_path.write_text(
            json.dumps(self.runs, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def list_datasets(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self.datasets)

    def create_dataset(
        self,
        name: str,
        description: str,
        document_ids: list[str],
        items: list[dict[str, Any]],
    ) -> dict[str, Any]:
        with self._lock:
            ds = {
                "id": f"ds_{uuid4().hex[:8]}",
                "name": name,
                "description": description,
                "document_ids": document_ids,
                "items": items,
                "created_at": _now_iso(),
            }
            self.datasets.insert(0, ds)
            self._save_datasets()
            return ds

    def get_dataset(self, dataset_id: str) -> dict[str, Any] | None:
        with self._lock:
            for d in self.datasets:
                if d["id"] == dataset_id:
                    return d
            return None

    def delete_dataset(self, dataset_id: str) -> bool:
        with self._lock:
            before = len(self.datasets)
            self.datasets = [d for d in self.datasets if d["id"] != dataset_id]
            if len(self.datasets) != before:
                self._save_datasets()
                return True
            return False

    def list_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self.runs)

    def save_run(self, run: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self.runs.insert(0, run)
            self._save_runs()
            return run


evaluation_store = EvaluationStore()
