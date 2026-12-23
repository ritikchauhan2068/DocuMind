from pathlib import Path
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.chat import router as chat_router
from app.api.documents import kb_router
from app.api.documents import router as documents_router
from app.api.evaluations import router as evaluations_router
from app.api.resources import router as resources_router
from app.api.workflow import (
    executions_router,
    overview_router,
    settings_router,
    workflow_router,
)
from app.core.config import config_manager

app = FastAPI(
    title="DocuMind",
    description="Premium Self-RAG Document Intelligence Platform",
    version="2.0.0",
)

configured_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
configured_origins.append("https://documind-two-peach.vercel.app")

app.add_middleware(
    CORSMiddleware,
    allow_origins=configured_origins + [
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "http://127.0.0.1:8000",
        "http://localhost:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(documents_router)
app.include_router(kb_router)
app.include_router(chat_router)
app.include_router(workflow_router)
app.include_router(executions_router)
app.include_router(evaluations_router)
app.include_router(resources_router)
app.include_router(settings_router)
app.include_router(overview_router)


@app.get("/health")
def health_check():
    cfg = config_manager.public_dict()
    return {
        "status": "ok",
        "service": "documind",
        "version": "2.0.0",
        "model": cfg["llm_model"],
        "embedding_provider": cfg["embedding_provider"],
        "embedding_model": cfg["embedding_model"],
        "embedding_dimension": cfg["embedding_dimension"],
        "vector_db": cfg["vector_db"],
        "api_key_configured": cfg["api_key_configured"],
        "nvidia_api_key_configured": cfg["nvidia_api_key_configured"],
        "embedding_api_key_configured": cfg["embedding_api_key_configured"],
    }


# Optional static serving when React frontend is built into frontend/dist
dist_dir = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if dist_dir.exists():
    app.mount("/", StaticFiles(directory=str(dist_dir), html=True), name="frontend")
