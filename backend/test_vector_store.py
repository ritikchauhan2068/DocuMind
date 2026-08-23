from app.services.embedding import EmbeddingService
from app.services.vector_store import VectorStore

embedding_service = EmbeddingService()

texts = [
    "Employees can claim hotel expenses during business travel.",
    "Employees receive twenty days of annual vacation.",
    "The company office is closed on public holidays.",
]

metadata = [
    {
        "page": 5,
        "text": texts[0],
    },
    {
        "page": 8,
        "text": texts[1],
    },
    {
        "page": 12,
        "text": texts[2],
    },
]

embedding=embedding_service.embed_texts(texts)

vector_store= VectorStore(
    dimension=len(embedding[0])

)
vector_store.add(
    embeddings=embedding,
    metadata=metadata,
)

question = "How much can I claim for accommodation during a work trip?"

query_embedding = embedding_service.embed_text(question)

results=vector_store.search(query_embedding,top_k=2)
for result in results:
    print("\nScore:", result["score"])
    print("Page:", result["metadata"]["page"])
    print("Text:", result["metadata"]["text"])
