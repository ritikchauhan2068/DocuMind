import json
import math
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import psutil

from app.core.pricing import calculate_execution_cost

MAX_RECORDS = 500
_PROCESS = psutil.Process()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_system_snapshot() -> dict[str, Any]:
    mem = _PROCESS.memory_info()
    vm = psutil.virtual_memory()
    proc_cpu = _PROCESS.cpu_percent(interval=None)
    sys_cpu = psutil.cpu_percent(interval=None)
    return {
        "timestamp": _now_iso(),
        "process_rss_mb": round(mem.rss / (1024 * 1024), 2),
        "system_ram_total_mb": round(vm.total / (1024 * 1024), 2),
        "system_ram_used_mb": round(vm.used / (1024 * 1024), 2),
        "system_ram_percent": round(vm.percent, 1),
        "process_cpu_percent": round(proc_cpu, 1),
        "system_cpu_percent": round(sys_cpu, 1),
    }


def estimate_tokens_from_text(text: str) -> int:
    if not text:
        return 0
    return max(1, math.ceil(len(text) / 4))


class ExecutionResourceTracker:
    """Collects real-time resource, token, latency, API, and psutil metrics for one execution."""

    def __init__(self, execution_id: str, llm_model: str, embedding_model: str):
        self.execution_id = execution_id
        self.llm_model = llm_model
        self.embedding_model = embedding_model
        self.started_at = _now_iso()
        self._t0 = time.perf_counter()

        snap = get_system_snapshot()
        self.memory_before_mb: float = snap["process_rss_mb"]
        self.peak_memory_mb: float = snap["process_rss_mb"]
        self.memory_after_mb: float = snap["process_rss_mb"]
        self.system_ram_percent: float = snap["system_ram_percent"]
        self.cpu_samples: list[float] = [snap["process_cpu_percent"]]
        self.sys_cpu_samples: list[float] = [snap["system_cpu_percent"]]

        # Token counters (LLM and Embedding kept strictly separate)
        self.llm_input_tokens = 0
        self.llm_output_tokens = 0
        self.grader_tokens = 0
        self.rewrite_tokens = 0
        self.revision_tokens = 0
        self.corrective_tokens = 0
        self.generation_tokens = 0
        self.query_embedding_tokens = 0
        self.embedding_tokens_estimated = False

        # Latency buckets (ms)
        self.retrieval_ms = 0
        self.embedding_ms = 0
        self.grading_ms = 0
        self.generation_ms = 0
        self.validation_ms = 0
        self.retry_overhead_ms = 0

        # API counters
        self.embedding_requests = 0
        self.generation_requests = 0
        self.grading_requests = 0
        self.failed_requests = 0
        self.retry_requests = 0
        self.rate_limit_errors = 0
        self.api_latencies_ms: list[int] = []

        # Cache & Checkpoint counters
        self.cache_hit = False
        self.tokens_saved_by_cache = 0
        self.api_requests_avoided = 0
        self.checkpoint_ops = 0

        # Per-node breakdown
        self.node_metrics: dict[str, dict[str, Any]] = {}

    def sample_system(self) -> dict[str, Any]:
        snap = get_system_snapshot()
        if snap["process_rss_mb"] > self.peak_memory_mb:
            self.peak_memory_mb = snap["process_rss_mb"]
        self.memory_after_mb = snap["process_rss_mb"]
        self.system_ram_percent = snap["system_ram_percent"]
        self.cpu_samples.append(snap["process_cpu_percent"])
        self.sys_cpu_samples.append(snap["system_cpu_percent"])
        return snap

    def record_llm_call(
        self,
        node: str,
        category: str,
        usage: dict[str, int],
        latency_ms: int,
        is_retry: bool = False,
    ) -> None:
        in_tok = int(usage.get("input_tokens", 0))
        out_tok = int(usage.get("output_tokens", 0))
        tot_tok = int(usage.get("total_tokens", in_tok + out_tok))

        self.llm_input_tokens += in_tok
        self.llm_output_tokens += out_tok
        self.api_latencies_ms.append(latency_ms)

        if category == "grading":
            self.grading_requests += 1
            self.grader_tokens += tot_tok
            self.grading_ms += latency_ms
        elif category == "generation":
            self.generation_requests += 1
            self.generation_tokens += tot_tok
            self.generation_ms += latency_ms
        elif category == "rewrite":
            self.generation_requests += 1
            self.rewrite_tokens += tot_tok
            self.retry_overhead_ms += latency_ms
        elif category == "revision":
            self.generation_requests += 1
            self.revision_tokens += tot_tok
            self.retry_overhead_ms += latency_ms
        elif category == "validation":
            self.grading_requests += 1
            self.grader_tokens += tot_tok
            self.validation_ms += latency_ms
        else:
            self.generation_requests += 1

        if is_retry:
            self.retry_requests += 1

        nm = self.node_metrics.setdefault(
            node,
            {
                "node": node,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "embedding_tokens": 0,
                "api_requests": 0,
                "latency_ms": 0,
                "model": self.llm_model,
            },
        )
        nm["input_tokens"] += in_tok
        nm["output_tokens"] += out_tok
        nm["total_tokens"] += tot_tok
        nm["api_requests"] += 1
        nm["latency_ms"] += latency_ms

    def record_embedding_call(
        self,
        node: str,
        tokens: int,
        estimated: bool,
        latency_ms: int,
        requests: int = 1,
        is_corrective: bool = False,
    ) -> None:
        self.query_embedding_tokens += tokens
        if estimated:
            self.embedding_tokens_estimated = True
        self.embedding_requests += requests
        self.embedding_ms += latency_ms
        self.api_latencies_ms.append(latency_ms)
        if is_corrective:
            self.corrective_tokens += tokens
            self.retry_overhead_ms += latency_ms

        nm = self.node_metrics.setdefault(
            node,
            {
                "node": node,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "embedding_tokens": 0,
                "api_requests": 0,
                "latency_ms": 0,
                "model": self.embedding_model,
            },
        )
        nm["embedding_tokens"] += tokens
        nm["api_requests"] += requests
        nm["latency_ms"] += latency_ms

    def record_api_error(self, error_msg: str) -> None:
        self.failed_requests += 1
        lower = error_msg.lower()
        if "429" in lower or "rate limit" in lower or "quota" in lower or "resource_exhausted" in lower:
            self.rate_limit_errors += 1

    def finalize(self, status: str) -> dict[str, Any]:
        snap = self.sample_system()
        total_ms = max(0, int((time.perf_counter() - self._t0) * 1000))
        total_llm = self.llm_input_tokens + self.llm_output_tokens
        total_api = self.embedding_requests + self.generation_requests + self.grading_requests
        avg_api_ms = (
            round(sum(self.api_latencies_ms) / len(self.api_latencies_ms), 1)
            if self.api_latencies_ms
            else 0.0
        )
        avg_proc_cpu = round(sum(self.cpu_samples) / len(self.cpu_samples), 1) if self.cpu_samples else 0.0
        avg_sys_cpu = round(sum(self.sys_cpu_samples) / len(self.sys_cpu_samples), 1) if self.sys_cpu_samples else 0.0

        cost = calculate_execution_cost(
            llm_model=self.llm_model,
            input_tokens=self.llm_input_tokens,
            output_tokens=self.llm_output_tokens,
            embedding_model=self.embedding_model,
            embedding_tokens=self.query_embedding_tokens,
        )

        return {
            "execution_id": self.execution_id,
            "timestamp": snap["timestamp"],
            "status": status,
            "llm_model": self.llm_model,
            "embedding_model": self.embedding_model,
            "tokens": {
                "llm_input_tokens": self.llm_input_tokens,
                "llm_output_tokens": self.llm_output_tokens,
                "total_llm_tokens": total_llm,
                "query_embedding_tokens": self.query_embedding_tokens,
                "embedding_tokens_estimated": self.embedding_tokens_estimated,
                "grader_tokens": self.grader_tokens,
                "rewrite_tokens": self.rewrite_tokens,
                "revision_tokens": self.revision_tokens,
                "corrective_tokens": self.corrective_tokens,
                "generation_tokens": self.generation_tokens,
            },
            "latency_ms": {
                "total_ms": total_ms,
                "retrieval_ms": self.retrieval_ms,
                "embedding_ms": self.embedding_ms,
                "grading_ms": self.grading_ms,
                "generation_ms": self.generation_ms,
                "validation_ms": self.validation_ms,
                "retry_overhead_ms": self.retry_overhead_ms,
            },
            "memory_mb": {
                "before_mb": self.memory_before_mb,
                "after_mb": self.memory_after_mb,
                "peak_mb": self.peak_memory_mb,
                "delta_mb": round(self.memory_after_mb - self.memory_before_mb, 2),
                "system_ram_percent": self.system_ram_percent,
            },
            "cpu_percent": {
                "process_avg": avg_proc_cpu,
                "system_avg": avg_sys_cpu,
            },
            "api": {
                "total_requests": total_api,
                "embedding_requests": self.embedding_requests,
                "generation_requests": self.generation_requests,
                "grading_requests": self.grading_requests,
                "failed_requests": self.failed_requests,
                "retry_requests": self.retry_requests,
                "rate_limit_errors": self.rate_limit_errors,
                "avg_latency_ms": avg_api_ms,
            },
            "cost": cost,
            "cache": {
                "cache_hit": self.cache_hit,
                "tokens_saved": self.tokens_saved_by_cache,
                "api_requests_avoided": self.api_requests_avoided,
            },
            "checkpoint_ops": self.checkpoint_ops,
            "node_metrics": self.node_metrics,
        }


class ResourceMetricsStore:
    def __init__(self, storage_dir: str = "storage"):
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.path = self.storage_dir / "resource_metrics.json"
        self._lock = threading.RLock()
        self.data: dict[str, list[dict[str, Any]]] = self._load()

    def _load(self) -> dict[str, list[dict[str, Any]]]:
        if self.path.exists():
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    return {
                        "executions": list(raw.get("executions", [])),
                        "indexing": list(raw.get("indexing", [])),
                    }
            except Exception:
                pass
        return {"executions": [], "indexing": []}

    def _save(self) -> None:
        self.path.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")

    def record_execution(self, profile: dict[str, Any]) -> None:
        with self._lock:
            eid = profile.get("execution_id")
            self.data["executions"] = [e for e in self.data["executions"] if e.get("execution_id") != eid]
            self.data["executions"].insert(0, profile)
            self.data["executions"] = self.data["executions"][:MAX_RECORDS]
            self._save()

    def record_indexing(self, record: dict[str, Any]) -> None:
        with self._lock:
            self.data["indexing"].insert(0, record)
            self.data["indexing"] = self.data["indexing"][:MAX_RECORDS]
            self._save()

    def _filter_by_range(
        self,
        items: list[dict[str, Any]],
        range_key: str,
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> list[dict[str, Any]]:
        if not items:
            return []
        if range_key == "last_execution":
            return items[:1]

        now = datetime.now(timezone.utc)
        cutoff: datetime | None = None
        end_dt: datetime | None = None

        if range_key == "24h":
            cutoff = now - timedelta(hours=24)
        elif range_key == "7d":
            cutoff = now - timedelta(days=7)
        elif range_key == "30d":
            cutoff = now - timedelta(days=30)
        elif range_key == "custom":
            if start_date:
                cutoff = datetime.fromisoformat(start_date.replace("Z", "+00:00"))
                if cutoff.tzinfo is None:
                    cutoff = cutoff.replace(tzinfo=timezone.utc)
            if end_date:
                end_dt = datetime.fromisoformat(end_date.replace("Z", "+00:00"))
                if end_dt.tzinfo is None:
                    end_dt = end_dt.replace(tzinfo=timezone.utc)

        filtered = []
        for it in items:
            ts_str = it.get("timestamp")
            if not ts_str:
                continue
            try:
                dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
            except Exception:
                continue
            if cutoff and dt < cutoff:
                continue
            if end_dt and dt > end_dt:
                continue
            filtered.append(it)
        return filtered

    def get_analytics(
        self,
        range_key: str = "7d",
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            execs = self._filter_by_range(self.data["executions"], range_key, start_date, end_date)
            indexing = self._filter_by_range(
                self.data["indexing"],
                "7d" if range_key == "last_execution" else range_key,
                start_date,
                end_date,
            )

        # Aggregate strictly from recorded events
        llm_in = sum(e["tokens"]["llm_input_tokens"] for e in execs)
        llm_out = sum(e["tokens"]["llm_output_tokens"] for e in execs)
        llm_tot = sum(e["tokens"]["total_llm_tokens"] for e in execs)
        query_emb_tok = sum(e["tokens"]["query_embedding_tokens"] for e in execs)
        idx_emb_tok = sum(i.get("embedding_tokens", 0) for i in indexing)
        emb_estimated = any(e["tokens"].get("embedding_tokens_estimated") for e in execs) or any(
            i.get("embedding_tokens_estimated") for i in indexing
        )

        latencies = sorted(e["latency_ms"]["total_ms"] for e in execs)
        total_latency_ms = sum(latencies)
        avg_latency_ms = round(total_latency_ms / len(latencies), 1) if latencies else None

        def percentile(sorted_vals: list[int], p: float) -> int | None:
            if len(sorted_vals) < 2:
                return None
            idx = min(len(sorted_vals) - 1, max(0, math.ceil((p / 100.0) * len(sorted_vals)) - 1))
            return sorted_vals[idx]

        peak_ram = max((e["memory_mb"]["peak_mb"] for e in execs), default=None)
        api_requests = sum(e["api"]["total_requests"] for e in execs) + sum(
            i.get("api_requests", 0) for i in indexing
        )
        failed_requests = sum(e["api"]["failed_requests"] for e in execs)
        retry_requests = sum(e["api"]["retry_requests"] for e in execs)
        rate_limits = sum(e["api"]["rate_limit_errors"] for e in execs)

        known_costs = [
            e["cost"]["estimated_usd"]
            for e in execs
            if e.get("cost", {}).get("estimated_usd") is not None
        ]
        total_est_cost = round(sum(known_costs), 6) if known_costs else None

        cache_hits = sum(1 for e in execs if (e.get("cache") or {}).get("cache_hit"))
        cache_misses = max(0, len(execs) - cache_hits)
        cache_hit_rate = round((cache_hits / len(execs)) * 100, 1) if execs else 0.0
        tokens_saved = sum(int((e.get("cache") or {}).get("tokens_saved", 0)) for e in execs)
        api_avoided = sum(int((e.get("cache") or {}).get("api_requests_avoided", 0)) for e in execs)
        checkpoint_ops = sum(int(e.get("checkpoint_ops", 0)) for e in execs)

        # Daily / monthly / model-wise / node-wise rollups
        daily: dict[str, dict[str, Any]] = {}
        monthly: dict[str, dict[str, Any]] = {}
        by_model: dict[str, dict[str, Any]] = {}
        by_node: dict[str, dict[str, Any]] = {}

        for e in execs:
            day = (e.get("timestamp") or "")[:10]
            month = (e.get("timestamp") or "")[:7]
            if day:
                d = daily.setdefault(day, {"date": day, "llm_tokens": 0, "embedding_tokens": 0, "executions": 0})
                d["llm_tokens"] += e["tokens"]["total_llm_tokens"]
                d["embedding_tokens"] += e["tokens"]["query_embedding_tokens"]
                d["executions"] += 1
            if month:
                m = monthly.setdefault(month, {"month": month, "llm_tokens": 0, "embedding_tokens": 0, "executions": 0})
                m["llm_tokens"] += e["tokens"]["total_llm_tokens"]
                m["embedding_tokens"] += e["tokens"]["query_embedding_tokens"]
                m["executions"] += 1

            mname = e.get("llm_model") or "unknown"
            bm = by_model.setdefault(
                mname,
                {"model": mname, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0, "requests": 0, "estimated_usd": 0.0},
            )
            bm["input_tokens"] += e["tokens"]["llm_input_tokens"]
            bm["output_tokens"] += e["tokens"]["llm_output_tokens"]
            bm["total_tokens"] += e["tokens"]["total_llm_tokens"]
            bm["requests"] += e["api"]["generation_requests"] + e["api"]["grading_requests"]
            if e.get("cost", {}).get("estimated_usd") is not None:
                bm["estimated_usd"] = round(bm["estimated_usd"] + float(e["cost"]["estimated_usd"]), 6)

            for nid, nm in (e.get("node_metrics") or {}).items():
                bn = by_node.setdefault(
                    nid,
                    {"node": nid, "runs": 0, "total_tokens": 0, "embedding_tokens": 0, "total_latency_ms": 0, "api_requests": 0},
                )
                bn["runs"] += 1
                bn["total_tokens"] += int(nm.get("total_tokens", 0))
                bn["embedding_tokens"] += int(nm.get("embedding_tokens", 0))
                bn["total_latency_ms"] += int(nm.get("latency_ms", 0))
                bn["api_requests"] += int(nm.get("api_requests", 0))

        timeseries = [
            {
                "timestamp": e["timestamp"],
                "execution_id": e["execution_id"],
                "llm_tokens": e["tokens"]["total_llm_tokens"],
                "embedding_tokens": e["tokens"]["query_embedding_tokens"],
                "latency_ms": e["latency_ms"]["total_ms"],
                "peak_ram_mb": e["memory_mb"]["peak_mb"],
                "process_cpu_percent": e["cpu_percent"]["process_avg"],
                "system_cpu_percent": e["cpu_percent"]["system_avg"],
            }
            for e in reversed(execs)
        ]

        return {
            "range": range_key,
            "execution_count": len(execs),
            "indexing_count": len(indexing),
            "current_system": get_system_snapshot(),
            "summary": {
                "llm_input_tokens": llm_in,
                "llm_output_tokens": llm_out,
                "total_llm_tokens": llm_tot,
                "query_embedding_tokens": query_emb_tok,
                "indexing_embedding_tokens": idx_emb_tok,
                "total_embedding_tokens": query_emb_tok + idx_emb_tok,
                "embedding_tokens_estimated": emb_estimated,
                "total_latency_ms": total_latency_ms,
                "avg_latency_ms": avg_latency_ms,
                "p50_latency_ms": percentile(latencies, 50),
                "p95_latency_ms": percentile(latencies, 95),
                "p99_latency_ms": percentile(latencies, 99),
                "peak_ram_mb": peak_ram,
                "api_requests": api_requests,
                "failed_requests": failed_requests,
                "retry_requests": retry_requests,
                "rate_limit_errors": rate_limits,
                "estimated_cost_usd": total_est_cost,
                "cost_status": "estimated" if total_est_cost is not None else "unknown",
                "cache_hits": cache_hits,
                "cache_misses": cache_misses,
                "cache_hit_rate": cache_hit_rate,
                "tokens_saved_by_cache": tokens_saved,
                "api_requests_avoided": api_avoided,
                "checkpoint_ops": checkpoint_ops,
            },
            "timeseries": timeseries,
            "daily": sorted(daily.values(), key=lambda x: x["date"]),
            "monthly": sorted(monthly.values(), key=lambda x: x["month"]),
            "by_model": list(by_model.values()),
            "by_node": sorted(by_node.values(), key=lambda x: x["total_latency_ms"], reverse=True),
            "recent_indexing": indexing[:20],
        }


resource_metrics_store = ResourceMetricsStore()
