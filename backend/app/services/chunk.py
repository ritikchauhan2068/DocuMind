def chunk_pages(
    pages: list[dict],
    chunk_size: int = 1000,
    overlap: int = 200,
) -> list[dict]:
    if overlap >= chunk_size:
        raise ValueError(
            "overlap must be smaller than chunk_size"
        )

    chunks=[]
    for page in pages:
        text=page["text"]
        page_number = page["page"]

        if not text:
            continue

        start=0

        while start < len(text):
            end= start + chunk_size

            chunk_text= text[start:end].strip()

            if chunk_text:
                chunks.append(
                    {
                    "page": page_number,
                    "text": chunk_text,
                })
            start+=chunk_size-overlap
    return chunks
