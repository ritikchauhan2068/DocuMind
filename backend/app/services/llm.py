import os

from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI

load_dotenv()


class LLMService:

    def __init__(self):
        self.llm = ChatGoogleGenerativeAI(
            model="gemini-3.5-flash",
            temperature=0,
            google_api_key=os.getenv("GOOGLE_API_KEY"),
        )

    def generate(self, prompt: str) -> str:
        response = self.llm.invoke(prompt)

        if isinstance(response.content, str):
            return response.content

        return "".join(
            block["text"]
            for block in response.content
            if block.get("type") == "text"
        )