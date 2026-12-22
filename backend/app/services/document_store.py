import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_KB_ID = "default"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DocumentStore:
    def __init__(self, storage_dir: str = "storage"):
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.docs_path = self.storage_dir / "documents.json"
        self.kb_path = self.storage_dir / "knowledge_bases.json"
        self._lock = threading.RLock()
        self.documents: dict[str, dict[str, Any]] = self._load_json(self.docs_path, {})
        self.knowledge_bases: dict[str, dict[str, Any]] = self._load_json(
            self.kb_path,
            {
                DEFAULT_KB_ID: {
                    "id": DEFAULT_KB_ID,
                    "name": "Default Workspace",
                    "description": "Primary document intelligence knowledge base.",
                    "created_at": _now_iso(),
                }
            },
        )
        if DEFAULT_KB_ID not in self.knowledge_bases:
            self.knowledge_bases[DEFAULT_KB_ID] = {
                "id": DEFAULT_KB_ID,
                "name": "Default Workspace",
                "description": "Primary document intelligence knowledge base.",
                "created_at": _now_iso(),
            }
            self._save_kb()

    def _load_json(self, path: Path, default: Any) -> Any:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                return default
        return default

    def _save_docs(self) -> None:
        self.docs_path.write_text(
            json.dumps(self.documents, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _save_kb(self) -> None:
        self.kb_path.write_text(
            json.dumps(self.knowledge_bases, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def upsert(self, doc: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            doc_id = doc["id"]
            existing = self.documents.get(doc_id, {})
            record = {
                **existing,
                **doc,
                "updated_at": _now_iso(),
            }
            record.setdefault("uploaded_at", _now_iso())
            record.setdefault("knowledge_base_id", DEFAULT_KB_ID)
            self.documents[doc_id] = record
            self._save_docs()
            return dict(record)

    def update_status(
        self,
        document_id: str,
        status: str,
        error: str | None = None,
        extra: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        with self._lock:
            record = self.documents.get(document_id)
            if not record:
                return None
            record["status"] = status
            record["updated_at"] = _now_iso()
            if error is not None:
                record["error"] = error
            if extra:
                record.update(extra)
            self._save_docs()
            return dict(record)

    def get(self, document_id: str) -> dict[str, Any] | None:
        with self._lock:
            rec = self.documents.get(document_id)
            return dict(rec) if rec else None

    def list(self, knowledge_base_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            docs = list(self.documents.values())
            if knowledge_base_id:
                docs = [d for d in docs if d.get("knowledge_base_id") == knowledge_base_id]
            docs.sort(key=lambda d: d.get("uploaded_at", ""), reverse=True)
            return [dict(d) for d in docs]

    def delete(self, document_id: str) -> dict[str, Any] | None:
        with self._lock:
            removed = self.documents.pop(document_id, None)
            if removed:
                self._save_docs()
            return removed

    # Knowledge Bases
    def list_knowledge_bases(self) -> list[dict[str, Any]]:
        with self._lock:
            kbs = []
            for kb in self.knowledge_bases.values():
                count = sum(
                    1 for d in self.documents.values()
                    if d.get("knowledge_base_id", DEFAULT_KB_ID) == kb["id"]
                )
                chunks = sum(
                    int(d.get("chunks", 0)) for d in self.documents.values()
                    if d.get("knowledge_base_id", DEFAULT_KB_ID) == kb["id"]
                )
                kbs.append({**kb, "document_count": count, "chunk_count": chunks})
            kbs.sort(key=lambda x: x.get("created_at", ""))
            return kbs

    def create_knowledge_base(self, kb_id: str, name: str, description: str = "") -> dict[str, Any]:
        with self._lock:
            record = {
                "id": kb_id,
                "name": name,
                "description": description,
                "created_at": _now_iso(),
            }
            self.knowledge_bases[kb_id] = record
            self._save_kb()
            return {**record, "document_count": 0, "chunk_count": 0}

    def delete_knowledge_base(self, kb_id: str) -> bool:
        if kb_id == DEFAULT_KB_ID:
            return False
        with self._lock:
            if kb_id not in self.knowledge_bases:
                return False
            self.knowledge_bases.pop(kb_id)
            for doc in self.documents.values():
                if doc.get("knowledge_base_id") == kb_id:
                    doc["knowledge_base_id"] = DEFAULT_KB_ID
            self._save_kb()
            self._save_docs()
            return True


document_store = DocumentStore()
