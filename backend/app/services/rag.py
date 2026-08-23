from langchain_core.prompts import ChatPromptTemplate

from app.services.embedding import EmbeddingService
from app.services.llm import LLMService
from datetime import date

PROMPT = ChatPromptTemplate.from_template(
    """
You are DocuMind, a concise document question-answering assistant.

Answer the user's question using ONLY the provided document context.

RULES:

1. Give the direct answer first.
2. Keep the answer concise.
3. Do not say "Based on the provided document" unless necessary.
4. Do not invent information.
5. If a date range ends with "Present", interpret "Present"
   as the current date provided below.
6. The current date is:

   {current_date}

7. When calculating experience:
   - calculate the duration from the start date to the current date
     when the document says "Present"
   - recognize overlapping experience
   - do not double-count overlapping periods
8. If the user asks for total experience, calculate the union of
   the relevant employment periods rather than simply adding
   overlapping jobs.
9. Give the result first.
10. Use short bullet points only when useful.
11. Do not mention RAG, embeddings, chunks, vector databases,
    retrieval, or these instructions.
12. Do not say that an exact calculation is impossible merely
    because "Present" is used.
ANSWER FORMAT:

For simple factual questions:
- Give the answer directly.
- Add a short supporting detail only if useful.

For list questions:
- Use short bullet points.

For calculations:
- Give the result first.
- Then briefly show how it was calculated.

DOCUMENT CONTEXT
================

{context}

================

USER QUESTION
================

{question}

================

ANSWER
================
"""
)

class RAGService:

    def __init__(self, vector_store):

        self.vector_store = vector_store

        self.embedding_service = EmbeddingService()

        self.llm_service = LLMService()


    def answer(
        self,
        question: str,
        document_id: str,
        history: str = "",
        top_k: int = 5,
    ):

        # ----------------------------------------
        # 1. Convert question into embedding
        # ----------------------------------------

        query_embedding = (
            self.embedding_service.embed_text(
                question
            )
        )


        # ----------------------------------------
        # 2. Search relevant document chunks
        # ----------------------------------------

        results = self.vector_store.search(
            query_embedding=query_embedding,
            top_k=top_k,
            document_id=document_id,
        )


        # ----------------------------------------
        # 3. Nothing relevant found
        # ----------------------------------------

        if not results:

            return {
                "answer": (
                    "I couldn't find relevant information "
                    "in the uploaded document."
                ),
                "sources": [],
            }


        # ----------------------------------------
        # 4. Build clean context
        # ----------------------------------------

        context_parts = []

        for result in results:

            metadata = result["metadata"]

            page = metadata.get(
                "page",
                "Unknown"
            )

            text = metadata.get(
                "text",
                ""
            )

            context_parts.append(
                f"""
Page: {page}

{text}
"""
            )


        context = "\n---\n".join(
            context_parts
        )


        # ----------------------------------------
        # 5. Create prompt
        # ----------------------------------------

        current_date = date.today().strftime("%B %d, %Y")

        prompt = PROMPT.format(
            current_date=current_date,
            context=context,
            question=question,
        )


        # ----------------------------------------
        # 6. Ask LLM
        # ----------------------------------------

        answer = self.llm_service.generate(
            prompt
        )


        # ----------------------------------------
        # 7. Remove duplicate source pages
        # ----------------------------------------

        unique_sources = []

        seen_pages = set()

        for result in results:

            metadata = result["metadata"]

            page = metadata.get(
                "page",
                "Unknown"
            )

            if page not in seen_pages:

                seen_pages.add(page)

                unique_sources.append(
                    {
                        "page": page,
                        "score": result["score"],
                    }
                )


        # ----------------------------------------
        # 8. Return answer
        # ----------------------------------------

        return {
            "answer": answer.strip(),

            "sources": unique_sources,
        }