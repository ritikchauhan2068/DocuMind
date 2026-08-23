from app.services.embedding import EmbeddingService
from app.services.vector_store import VectorStore
from app.services.rag import RAGService


embedding_service = EmbeddingService()


texts = [
    "Hotel reimbursement is limited to ₹10,000 per night.",
    "Employees receive twenty days of annual vacation.",
    "The office is closed on public holidays.",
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


embeddings = embedding_service.embed_texts(texts)


vector_store = VectorStore(
    dimension=len(embeddings[0])
)


vector_store.add(
    embeddings=embeddings,
    metadata=metadata,
)


rag_service = RAGService(
    vector_store=vector_store
)


result = rag_service.answer(
    "What is the hotel reimbursement limit?"
)


print("\nANSWER:")
print(result["answer"])

print("\nSOURCES:")
print(result["sources"])