from app.services.chunk import chunk_pages

pages = [
    {
        "page": 1,
        "text": "ABCDEFGHIJKLMNOPQRSTUVWXYZ" * 5,
    }
]


chunks = chunk_pages(
    pages,
    chunk_size=30,
    overlap=10,
)

print("Number of chunks:", len(chunks))
for i, chunk in enumerate(chunks, start=1):
    print(f"\n--- Chunk {i} ---")
    print("Page:", chunk["page"])
    print("Text:", chunk["text"])