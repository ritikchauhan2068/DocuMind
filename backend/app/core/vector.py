from app.services.vector_store import VectorStore


vector_store = VectorStore(
    dimension=384,
    storage_dir="storage",
)