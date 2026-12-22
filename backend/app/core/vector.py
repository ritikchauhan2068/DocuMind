from app.core.config import config_manager
from app.services.vector_store import VectorStore

vector_store = VectorStore(
    dimension=config_manager.get().embedding_dimension,
    storage_dir="storage",
)
