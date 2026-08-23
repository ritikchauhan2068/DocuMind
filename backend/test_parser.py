from app.services.parser import extract_text_from_pdf
from pathlib import Path

pdf_path = Path("uploads/0aa36019-6d3a-40e6-8e6e-ab6b7cbcba4e.pdf")
pages = extract_text_from_pdf(pdf_path)

print(f"Total pages: {len(pages)}")

for page in pages:
    print("\n--- Page", page["page"], "---")
    print(page["text"][:500])
