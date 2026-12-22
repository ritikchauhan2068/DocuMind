from pathlib import Path

from pypdf import PdfReader


def extract_text_from_pdf(file_path: Path) -> list[dict]:
    reader = PdfReader(file_path)
    pages = []
    for page_number, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        pages.append(
            {
                "page": page_number,
                "text": text.strip(),
            }
        )
    return pages


def extract_text_from_docx(file_path: Path) -> list[dict]:
    try:
        from docx import Document
    except ImportError as exc:
        raise ValueError("DOCX support requires python-docx to be installed.") from exc

    doc = Document(str(file_path))
    paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]

    # Include table content so structured specs/policies aren't dropped
    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                paragraphs.append(" | ".join(cells))

    if not paragraphs:
        return []

    # Group paragraphs into virtual pages (~2800 chars per page) for consistent citations
    pages = []
    buffer: list[str] = []
    char_count = 0
    page_num = 1
    for para in paragraphs:
        if buffer and char_count + len(para) > 2800:
            pages.append({"page": page_num, "text": "\n\n".join(buffer)})
            page_num += 1
            buffer = []
            char_count = 0
        buffer.append(para)
        char_count += len(para) + 2
    if buffer:
        pages.append({"page": page_num, "text": "\n\n".join(buffer)})
    return pages


def extract_text_from_txt(file_path: Path) -> list[dict]:
    raw = file_path.read_text(encoding="utf-8", errors="replace").strip()
    if not raw:
        return []

    sections = [s.strip() for s in raw.split("\f") if s.strip()]
    if len(sections) > 1:
        return [{"page": idx, "text": sec} for idx, sec in enumerate(sections, start=1)]

    # Split long TXT files into virtual pages (~2800 chars) on paragraph boundaries
    paragraphs = [p.strip() for p in raw.split("\n\n") if p.strip()]
    if not paragraphs:
        return [{"page": 1, "text": raw}]

    pages = []
    buffer: list[str] = []
    char_count = 0
    page_num = 1
    for para in paragraphs:
        if buffer and char_count + len(para) > 2800:
            pages.append({"page": page_num, "text": "\n\n".join(buffer)})
            page_num += 1
            buffer = []
            char_count = 0
        buffer.append(para)
        char_count += len(para) + 2
    if buffer:
        pages.append({"page": page_num, "text": "\n\n".join(buffer)})
    return pages


def extract_text_from_file(file_path: Path, file_ext: str | None = None) -> list[dict]:
    ext = (file_ext or file_path.suffix).lower()
    if ext == ".pdf":
        return extract_text_from_pdf(file_path)
    if ext == ".docx":
        return extract_text_from_docx(file_path)
    if ext in {".txt", ".md"}:
        return extract_text_from_txt(file_path)
    raise ValueError(f"Unsupported file format: {ext}. Supported formats: PDF, DOCX, TXT.")
