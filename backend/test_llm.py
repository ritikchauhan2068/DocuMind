from app.services.llm import LLMService


llm_service = LLMService()

response = llm_service.generate(
    "Explain RAG in simple terms."
)

print(response)