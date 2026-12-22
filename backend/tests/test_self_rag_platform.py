import asyncio
import json
import sys
from pathlib import Path
from unittest.mock import patch

import httpx
import numpy as np
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def _isolated_cache_and_memory(tmp_path: Path):
    from app.services.answer_cache import AnswerCacheService
    from app.services.conversation_memory import ConversationMemoryService

    iso_cache = AnswerCacheService(db_path=str(tmp_path / "iso_cache.db"))
    iso_mem = ConversationMemoryService(db_path=str(tmp_path / "iso_mem.db"))
    with (
        patch("app.services.self_rag_graph.answer_cache", iso_cache),
        patch("app.services.self_rag_graph.conversation_memory", iso_mem),
    ):
        yield
from app.services.chunk import chunk_pages  # noqa: E402
from app.services.parser import extract_text_from_file  # noqa: E402
from app.services.self_rag_graph import (  # noqa: E402
    WORKFLOW_NODES,
    SelfRAGPipeline,
    get_workflow_definition,
)
from app.services.vector_store import VectorStore  # noqa: E402


class FakeEmbeddingService:
    model_name = "fake-mini-lm"

    def embed_text(self, text: str) -> list[float]:
        vec = np.zeros(8, dtype="float32")
        for i, ch in enumerate(text.lower()):
            vec[i % 8] += (ord(ch) % 13) + 1.0
        norm = float(np.linalg.norm(vec)) or 1.0
        return (vec / norm).tolist()

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_text(t) for t in texts]


class ScriptedLLMService:
    model_name = "gemini-test"

    def __init__(self, json_responses: list[dict], text_responses: list[str]):
        self._json = list(json_responses)
        self._text = list(text_responses)

    def generate_json(self, prompt: str) -> dict:
        data = self._json.pop(0) if self._json else {}
        return {
            "data": data,
            "raw_text": json.dumps(data),
            "model": self.model_name,
            "usage": {"input_tokens": 12, "output_tokens": 8, "total_tokens": 20},
        }

    def generate_with_usage(self, prompt: str) -> dict:
        text = self._text.pop(0) if self._text else "Default response"
        return {
            "text": text,
            "model": self.model_name,
            "usage": {"input_tokens": 15, "output_tokens": 10, "total_tokens": 25},
        }

    def generate(self, prompt: str) -> str:
        return self.generate_with_usage(prompt)["text"]


def _build_temp_store(tmp_path: Path) -> VectorStore:
    emb = FakeEmbeddingService()
    vs = VectorStore(dimension=8, storage_dir=str(tmp_path / "vs"))
    docs = [
        {"document_id": "doc1", "filename": "policy.txt", "page": 1, "text": "Notice period for employees is 60 days in writing."},
        {"document_id": "doc1", "filename": "policy.txt", "page": 2, "text": "Annual vacation allowance is 20 paid days per year."},
        {"document_id": "doc2", "filename": "travel.txt", "page": 1, "text": "Hotel reimbursement is capped at $200 per night."},
    ]
    vs.add(emb.embed_texts([d["text"] for d in docs]), docs)
    return vs


def test_workflow_definition_has_all_18_nodes():
    defn = get_workflow_definition()
    ids = [n["id"] for n in defn["nodes"]]
    expected = [
        "START", "QUERY_ANALYZER", "RETRIEVAL_DECISION", "DIRECT_GENERATION",
        "HYBRID_RETRIEVAL", "DOCUMENT_RELEVANCE_GRADER", "QUERY_REWRITER",
        "CONTEXT_FILTER", "RERANKER", "CONTEXT_ASSEMBLER", "ANSWER_GENERATOR",
        "HALLUCINATION_GRADER", "CORRECTIVE_RETRIEVAL", "ANSWER_REVISION",
        "ABSTAIN", "ANSWER_RELEVANCE_GRADER", "FINAL_RESPONSE", "END",
    ]
    assert ids == expected
    assert len(WORKFLOW_NODES) == 18


def test_vector_store_hybrid_and_delete(tmp_path: Path):
    emb = FakeEmbeddingService()
    vs = _build_temp_store(tmp_path)
    assert vs.count_chunks() == 3

    hyb = vs.hybrid_search(
        query="notice period employees",
        query_embedding=emb.embed_text("notice period employees"),
        top_k=2,
        document_ids=["doc1"],
    )
    assert len(hyb["dense"]) == 2
    assert len(hyb["keyword"]) >= 1
    assert hyb["keyword"][0]["metadata"]["page"] == 1
    assert len(hyb["hybrid"]) == 2

    removed = vs.delete_document("doc1")
    assert removed == 2
    assert vs.count_chunks() == 1
    assert vs.count_chunks("doc2") == 1


def test_parser_and_chunker_txt(tmp_path: Path):
    p = tmp_path / "sample.txt"
    p.write_text("First paragraph about policies.\n\nSecond paragraph about deadlines.", encoding="utf-8")
    pages = extract_text_from_file(p)
    assert len(pages) == 1
    chunks = chunk_pages(pages, chunk_size=40, overlap=10)
    assert len(chunks) >= 2


def test_self_rag_grounded_happy_path(tmp_path: Path):
    vs = _build_temp_store(tmp_path)
    llm = ScriptedLLMService(
        json_responses=[
            {"intent": "factual", "complexity": "simple", "standalone_query": "What is the notice period?", "key_terms": ["notice", "period"], "needs_document_context": True},
            {"grades": [{"index": 1, "relevant": True, "score": 0.95, "reason": "States notice period"}, {"index": 2, "relevant": False, "score": 0.1, "reason": "Vacation only"}]},
            {"status": "FULLY SUPPORTED", "faithfulness_score": 0.98, "unsupported_claims": [], "missing_evidence_query": "", "summary": "Fully grounded."},
            {"status": "RELEVANT", "score": 0.96, "reason": "Directly answers."},
        ],
        text_responses=["The notice period is 60 days in writing [S1]."],
    )
    pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService(), llm_service=llm)
    events = []
    trace = pipeline.run(
        question="What is the notice period?",
        session_id="s1",
        document_ids=["doc1"],
        document_names={"doc1": "policy.txt"},
        emit=events.append,
    )

    assert trace["status"] == "COMPLETED"
    assert trace["answer_mode"] == "document_grounded"
    assert trace["validation"]["final_status"] == "PASSED"
    assert trace["metrics"]["retrieval_attempts"] == 1
    assert trace["metrics"]["rewrite_count"] == 0
    assert trace["node_states"]["DIRECT_GENERATION"]["status"] == "SKIPPED"
    assert trace["node_states"]["QUERY_REWRITER"]["status"] == "SKIPPED"
    assert trace["node_states"]["HALLUCINATION_GRADER"]["status"] == "COMPLETED"
    assert any(e["event_type"] == "retrieval_completed" for e in events)
    assert any(e["event_type"] == "execution_completed" for e in events)


def test_self_rag_query_rewrite_loop(tmp_path: Path):
    vs = _build_temp_store(tmp_path)
    llm = ScriptedLLMService(
        json_responses=[
            {"intent": "factual", "complexity": "simple", "standalone_query": "departure window?", "key_terms": ["departure"], "needs_document_context": True},
            # First grade: all irrelevant -> triggers rewrite
            {"grades": [{"index": 1, "relevant": False, "score": 0.1, "reason": "No match"}, {"index": 2, "relevant": False, "score": 0.1, "reason": "No match"}]},
            # Rewrite response
            {"rewritten_query": "employee notice period days", "reason": "Mapped departure window to notice period."},
            # Second grade: relevant
            {"grades": [{"index": 1, "relevant": True, "score": 0.92, "reason": "Contains 60 days notice period"}, {"index": 2, "relevant": False, "score": 0.1, "reason": "Not relevant"}]},
            {"status": "FULLY SUPPORTED", "faithfulness_score": 0.95, "unsupported_claims": [], "missing_evidence_query": "", "summary": "Grounded."},
            {"status": "RELEVANT", "score": 0.93, "reason": "Clear answer."},
        ],
        text_responses=["The employee notice period is 60 days [S1]."],
    )
    pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService(), llm_service=llm)
    trace = pipeline.run(question="departure window?", session_id="s2", document_ids=["doc1"])

    assert trace["status"] == "COMPLETED"
    assert trace["metrics"]["retrieval_attempts"] == 2
    assert trace["metrics"]["rewrite_count"] == 1
    assert len(trace["query_transformations"]) == 2 or len(trace["query_transformations"]) == 1
    assert trace["node_states"]["QUERY_REWRITER"]["status"] == "WARNING"
    assert any(e["event_type"] == "query_rewritten" for e in trace["events"])


def test_self_rag_direct_branch_no_retrieval(tmp_path: Path):
    vs = _build_temp_store(tmp_path)
    llm = ScriptedLLMService(
        json_responses=[
            {"intent": "greeting", "complexity": "simple", "standalone_query": "Hello!", "key_terms": [], "needs_document_context": False},
        ],
        text_responses=["Hello! How can I help you analyze your documents today?"],
    )
    pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService(), llm_service=llm)
    trace = pipeline.run(question="Hello!", session_id="s3", document_ids=["doc1"])

    assert trace["status"] == "COMPLETED"
    assert trace["answer_mode"] == "general_no_retrieval"
    assert trace["node_states"]["DIRECT_GENERATION"]["status"] == "COMPLETED"
    assert trace["node_states"]["HYBRID_RETRIEVAL"]["status"] == "SKIPPED"


def test_self_rag_missing_api_key_reports_real_failure(tmp_path: Path):
    vs = _build_temp_store(tmp_path)
    pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService())
    with patch("app.services.llm.get_gemini_api_key", return_value=None):
        trace = pipeline.run(question="What is the notice period?", session_id="s_fail", document_ids=["doc1"])
    assert trace["status"] == "FAILED"
    assert "API key" in (trace["error"] or "")
    assert trace["node_states"]["QUERY_ANALYZER"]["status"] == "FAILED"


def test_fastapi_endpoints_and_sse_stream():
    async def _run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            h = await client.get("/health")
            assert h.status_code == 200
            assert h.json()["status"] == "ok"

            wf = await client.get("/workflow/definition")
            assert wf.status_code == 200
            assert len(wf.json()["nodes"]) == 18

            ov = await client.get("/overview")
            assert ov.status_code == 200
            assert "documents_count" in ov.json()

            cfg = await client.get("/settings")
            assert cfg.status_code == 200
            cfg_data = cfg.json()
            assert "api_key_configured" in cfg_data
            assert "nvidia_api_key_configured" in cfg_data
            assert cfg_data["embedding_provider"] in {"gemini", "nvidia"}
            assert "google_api_key" not in cfg_data
            assert "nvidia_api_key" not in cfg_data
            assert "api_key" not in cfg_data

            sess = await client.post("/chat/session", json={"document_id": ""})
            assert sess.status_code == 200
            sid = sess.json()["session_id"]

            # Stream emits real failure event cleanly if API key missing
            with patch("app.services.llm.get_gemini_api_key", return_value=None):
                res = await client.post("/chat/stream", json={"session_id": sid, "question": "Hello"})
            assert res.status_code == 200
            assert "text/event-stream" in res.headers["content-type"]
            lines = [ln for ln in res.text.split("\n") if ln.startswith("data:")]
            assert len(lines) >= 3
            parsed = [json.loads(ln[5:].strip()) for ln in lines]
            types = [e["event_type"] for e in parsed]
            assert "execution_started" in types
            assert "execution_failed" in types
            assert "trace_snapshot" in types

    asyncio.run(_run())


def test_document_upload_preview_and_delete_txt(tmp_path: Path):
    async def _run():
        fake_emb = FakeEmbeddingService()
        vs = VectorStore(dimension=8, storage_dir=str(tmp_path / "vs"))
        with (
            patch("app.api.documents.vector_store", vs),
            patch("app.api.documents.document_processor.vector_store", vs),
            patch("app.api.documents.document_processor.embedding_service", fake_emb),
            patch("app.api.documents.UPLOAD_DIR", tmp_path / "uploads"),
        ):
            (tmp_path / "uploads").mkdir(parents=True, exist_ok=True)
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                up = await client.post(
                    "/documents/upload",
                    files={"file": ("notes.txt", b"Notice period is 45 days for contractors.", "text/plain")},
                )
                assert up.status_code == 200
                doc_id = up.json()["document_id"]
                assert up.json()["indexing_status"] == "READY"
                assert up.json()["chunks"] >= 1

                txt = await client.get(f"/documents/{doc_id}/text")
                assert txt.status_code == 200
                assert "45 days" in txt.json()["pages"][0]["text"]

                dl = await client.delete(f"/documents/{doc_id}")
                assert dl.status_code == 200
                assert dl.json()["deleted"] is True

    asyncio.run(_run())


def test_embedding_service_gemini_and_nvidia_and_dimension_guard(tmp_path: Path):
    from unittest.mock import MagicMock

    import pytest

    from app.services.embedding import EmbeddingConfigurationError, EmbeddingService

    # Gemini provider passes task_type and output_dimensionality
    svc_gem = EmbeddingService(provider="gemini", model_name="gemini-embedding-001", dimension=768)
    fake_embedder = MagicMock()
    fake_embedder.embed_query.return_value = [0.1] * 768
    fake_embedder.embed_documents.return_value = [[0.2] * 768, [0.3] * 768]
    with (
        patch("app.services.embedding.get_gemini_api_key", return_value="gem-test-key"),
        patch.object(svc_gem, "_get_gemini_embedder", return_value=fake_embedder),
    ):
        q_vec = svc_gem.embed_text("What is the notice period?")
        d_vecs = svc_gem.embed_texts(["Doc 1", "Doc 2"])
    assert len(q_vec) == 768
    assert len(d_vecs) == 2 and len(d_vecs[0]) == 768
    fake_embedder.embed_query.assert_called_once_with(
        "What is the notice period?", task_type="RETRIEVAL_QUERY", output_dimensionality=768
    )
    fake_embedder.embed_documents.assert_called_once_with(
        ["Doc 1", "Doc 2"], batch_size=100, task_type="RETRIEVAL_DOCUMENT", output_dimensionality=768
    )

    # NVIDIA provider sends input_type="query" / "passage"
    svc_nv = EmbeddingService(provider="nvidia", model_name="nvidia/nv-embedqa-e5-v5", dimension=1024)
    captured_payloads = []

    class FakeResp:
        status_code = 200
        text = "ok"

        def __init__(self, count: int):
            self._count = count

        def json(self):
            return {"data": [{"index": i, "embedding": [0.5] * 4} for i in range(self._count)]}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            captured_payloads.append((url, json))
            return FakeResp(len(json["input"]))

    with (
        patch("app.services.embedding.get_nvidia_api_key", return_value="nvapi-test"),
        patch("app.services.embedding.httpx.Client", FakeClient),
    ):
        assert len(svc_nv.embed_text("query text")) == 4
        assert len(svc_nv.embed_texts(["p1", "p2"])) == 2

    assert captured_payloads[0][0] == "https://integrate.api.nvidia.com/v1/embeddings"
    assert captured_payloads[0][1]["input_type"] == "query"
    assert captured_payloads[1][1]["input_type"] == "passage"

    # Missing keys raise EmbeddingConfigurationError cleanly
    with patch("app.services.embedding.get_nvidia_api_key", return_value=None):
        with pytest.raises(EmbeddingConfigurationError):
            svc_nv.embed_text("hello")
    with patch("app.services.embedding.get_gemini_api_key", return_value=None):
        with pytest.raises(EmbeddingConfigurationError):
            svc_gem.embed_text("hello")

    # VectorStore adapts on empty index and rejects mismatch on populated index
    vs = VectorStore(dimension=768, storage_dir=str(tmp_path / "dim_vs"))
    vs.add([[1.0, 0.0, 0.0, 0.0]], [{"document_id": "d1", "page": 1, "text": "hello"}])
    assert vs.index.d == 4
    with pytest.raises(ValueError, match="dimension mismatch"):
        vs.add([[1.0, 0.0]], [{"document_id": "d2", "page": 1, "text": "oops"}])
    with pytest.raises(ValueError, match="dimension mismatch"):
        vs.search([1.0, 0.0])


def test_resource_monitoring_and_cost_analytics(tmp_path: Path):
    from app.core.pricing import calculate_execution_cost
    from app.services.resource_monitor import ResourceMetricsStore, get_system_snapshot

    snap = get_system_snapshot()
    assert snap["process_rss_mb"] > 0
    assert snap["system_ram_total_mb"] > 0
    assert 0.0 <= snap["system_ram_percent"] <= 100.0

    # Cost estimation: known Gemini model vs unknown model
    known = calculate_execution_cost(
        llm_model="gemini-3.5-flash",
        input_tokens=1000,
        output_tokens=500,
        embedding_model="gemini-embedding-001",
        embedding_tokens=200,
    )
    assert known["status"] == "estimated"
    assert known["estimated_usd"] > 0

    unknown = calculate_execution_cost(
        llm_model="unknown-custom-model",
        input_tokens=1000,
        output_tokens=500,
        embedding_model="nvidia/nv-embedqa-e5-v5",
        embedding_tokens=200,
    )
    assert unknown["status"] == "unknown"
    assert unknown["estimated_usd"] is None

    # Pipeline produces resource_profile and persists to ResourceMetricsStore
    vs = _build_temp_store(tmp_path)
    llm = ScriptedLLMService(
        json_responses=[
            {"intent": "factual", "complexity": "simple", "standalone_query": "Notice period?", "key_terms": ["notice"], "needs_document_context": True},
            {"grades": [{"index": 1, "relevant": True, "score": 0.95, "reason": "Relevant"}]},
            {"status": "FULLY SUPPORTED", "faithfulness_score": 0.98, "unsupported_claims": [], "missing_evidence_query": "", "summary": "Grounded"},
            {"status": "RELEVANT", "score": 0.95, "reason": "Relevant"},
        ],
        text_responses=["The notice period is 60 days [S1]."],
    )
    store = ResourceMetricsStore(storage_dir=str(tmp_path / "rm"))
    with patch("app.services.self_rag_graph.resource_metrics_store", store):
        pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService(), llm_service=llm)
        trace = pipeline.run(question="What is the notice period?", session_id="s_res", document_ids=["doc1"])

    rp = trace["resource_profile"]
    assert rp["tokens"]["llm_input_tokens"] > 0
    assert rp["tokens"]["llm_output_tokens"] > 0
    assert rp["tokens"]["total_llm_tokens"] == rp["tokens"]["llm_input_tokens"] + rp["tokens"]["llm_output_tokens"]
    assert rp["api"]["total_requests"] >= 4
    assert rp["memory_mb"]["peak_mb"] >= rp["memory_mb"]["before_mb"]

    analytics = store.get_analytics(range_key="7d")
    assert analytics["execution_count"] == 1
    assert analytics["summary"]["total_llm_tokens"] == rp["tokens"]["total_llm_tokens"]
    assert analytics["summary"]["api_requests"] == rp["api"]["total_requests"]


def test_conversational_memory_cache_and_streaming(tmp_path: Path):
    from app.services.answer_cache import AnswerCacheService, build_cache_key
    from app.services.conversation_memory import ConversationMemoryService

    # 1. Cache hit, miss, 10-day expiration, and document invalidation
    cache = AnswerCacheService(db_path=str(tmp_path / "cache.db"), ttl_seconds=10 * 24 * 3600)
    k1 = build_cache_key("What is the notice period?", "t1", ["doc1"], {"doc1": "v1"}, "gemini-3.5-flash")
    assert cache.get_cached_answer(k1) is None  # miss
    cache.save_cached_answer(k1, {"answer": "60 days", "total_llm_tokens": 120})
    assert cache.get_cached_answer(k1)["answer"] == "60 days"  # hit

    # Document version change invalidates key
    k2 = build_cache_key("What is the notice period?", "t1", ["doc1"], {"doc1": "v2"}, "gemini-3.5-flash")
    assert k2 != k1
    assert cache.get_cached_answer(k2) is None

    # Expired entry cleanup
    cache.save_cached_answer("expired_k", {"answer": "old"}, ttl_seconds=-1)
    assert cache.get_cached_answer("expired_k") is None

    # 2. Conversation memory isolation & expiration
    mem = ConversationMemoryService(db_path=str(tmp_path / "mem.db"), ttl_seconds=10 * 24 * 3600)
    mem.save_state("user_a", user_profile={"name": "Ritik", "profession": "Python developer"})
    mem.save_state("user_b", user_profile={"name": "Alex"})
    assert mem.get_state("user_a")["user_profile"]["name"] == "Ritik"
    assert mem.get_state("user_b")["user_profile"]["name"] == "Alex"

    # 3. End-to-end conversational + cache hit + streaming in SelfRAGPipeline
    vs = _build_temp_store(tmp_path)
    llm = ScriptedLLMService(
        json_responses=[
            {
                "intent": "USER_INFORMATION",
                "complexity": "simple",
                "standalone_query": "My name is Ritik.",
                "key_terms": [],
                "needs_document_context": False,
                "extracted_user_facts": {"name": "Ritik"},
            },
        ],
        text_responses=["Nice to meet you, Ritik!"],
    )
    with (
        patch("app.services.self_rag_graph.answer_cache", cache),
        patch("app.services.self_rag_graph.conversation_memory", mem),
    ):
        pipeline = SelfRAGPipeline(vector_store=vs, embedding_service=FakeEmbeddingService(), llm_service=llm)
        ev1 = []
        t1 = pipeline.run(question="My name is Ritik.", session_id="thread_1", emit=ev1.append)
        assert t1["status"] == "COMPLETED"
        assert t1["cache_hit"] is False
        assert t1["response_mode"] == "CONVERSATIONAL MODE"
        assert mem.get_state("thread_1")["user_profile"]["name"] == "Ritik"

        # Ask memory query -> first run is CONVERSATIONAL MODE, second identical run is CACHE HIT
        llm._json.append({
            "intent": "MEMORY_QUERY",
            "complexity": "simple",
            "standalone_query": "What is my name?",
            "key_terms": [],
            "needs_document_context": False,
            "extracted_user_facts": {},
        })
        llm._text.append("Your name is Ritik.")
        t2 = pipeline.run(question="What is my name?", session_id="thread_1")
        assert t2["status"] == "COMPLETED"
        assert t2["cache_hit"] is False

        ev3 = []
        t3 = pipeline.run(question="What is my name?", session_id="thread_1", emit=ev3.append)
        assert t3["status"] == "COMPLETED"
        assert t3["cache_hit"] is True
        assert t3["response_mode"] == "CACHE HIT"
        assert any(e["event_type"] == "answer_token" for e in ev3)
