from sentence_transformers import SentenceTransformer
from sklearn.metrics.pairwise import cosine_similarity


model = SentenceTransformer("all-MiniLM-L6-v2")


texts = [
    "Employees can claim hotel expenses during business travel.",
    "Workers can get accommodation reimbursement on work trips.",
    "Employees receive twenty days of annual vacation.",
]


embeddings = model.encode(texts)

similarity = cosine_similarity(embeddings)

print(similarity)