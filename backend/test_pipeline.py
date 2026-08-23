from app.services.chunk import chunk_pages
from app.services.parser import extract_text_from_pdf
from pathlib import Path

pdf_path=Path("uploads/0aa36019-6d3a-40e6-8e6e-ab6b7cbcba4e.pdf")

pages=extract_text_from_pdf(pdf_path)
chunks=chunk_pages(pages)
print("Pages:", len(pages))
print("Chunks:", len(chunks))

for i, chunk in enumerate(chunks[:5], start=1):
    print(f"\n--- Chunk {i} ---")
    print("Page:", chunk["page"])
    print("Text:", chunk["text"][:300])