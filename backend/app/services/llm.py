import json
import re
from typing import Any

from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI

from app.core.config import config_manager, get_gemini_api_key

load_dotenv()


class LLMConfigurationError(RuntimeError):
    """Raised when the Gemini API key is missing or invalid."""


class LLMService:

    def __init__(self, model: str | None = None, temperature: float | None = None):
        self._explicit_model = model
        self._explicit_temperature = temperature
        self._client: ChatGoogleGenerativeAI | None = None
        self._client_key: tuple[str, float, str] | None = None

    @property
    def model_name(self) -> str:
        if self._explicit_model:
            return self._explicit_model
        return config_manager.get().llm_model

    @property
    def temperature(self) -> float:
        if self._explicit_temperature is not None:
            return self._explicit_temperature
        return config_manager.get().temperature

    def _get_client(self) -> ChatGoogleGenerativeAI:
        api_key = get_gemini_api_key()
        if not api_key:
            raise LLMConfigurationError(
                "Google Gemini API key is not configured. Set GOOGLE_API_KEY or GEMINI_API_KEY in backend/.env."
            )
        model = self.model_name
        temp = self.temperature
        key_tuple = (model, temp, api_key[:4] + str(len(api_key)))
        if self._client is None or self._client_key != key_tuple:
            self._client = ChatGoogleGenerativeAI(
                model=model,
                temperature=temp,
                google_api_key=api_key,
            )
            self._client_key = key_tuple
        return self._client

    def _extract_text(self, content: Any) -> str:
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            parts = []
            for block in content:
                if isinstance(block, str):
                    parts.append(block)
                elif isinstance(block, dict) and block.get("type") == "text":
                    parts.append(block.get("text", ""))
            return "".join(parts)
        return str(content)

    def _extract_usage(self, response: Any) -> dict[str, int]:
        usage = getattr(response, "usage_metadata", None)
        if not isinstance(usage, dict):
            meta = getattr(response, "response_metadata", {}) or {}
            usage = meta.get("token_usage") or meta.get("usage_metadata") or {}
        input_tokens = int(usage.get("input_tokens") or usage.get("prompt_token_count") or 0)
        output_tokens = int(usage.get("output_tokens") or usage.get("candidates_token_count") or 0)
        total_tokens = int(usage.get("total_tokens") or usage.get("total_token_count") or (input_tokens + output_tokens))
        return {
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": total_tokens,
        }

    def generate(self, prompt: str) -> str:
        result = self.generate_with_usage(prompt)
        return result["text"]

    def stream_generate(self, prompt: str, on_chunk=None) -> dict[str, Any]:
        """Stream tokens from Google Gemini using the native LangChain .stream() interface."""
        client = self._get_client()
        chunks: list[str] = []
        usage = {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
        for msg_chunk in client.stream(prompt):
            text_piece = self._extract_text(getattr(msg_chunk, "content", ""))
            if text_piece:
                chunks.append(text_piece)
                if on_chunk:
                    on_chunk(text_piece)
            chunk_usage = self._extract_usage(msg_chunk)
            if chunk_usage["total_tokens"] > 0:
                usage = chunk_usage
        return {
            "text": "".join(chunks),
            "model": self.model_name,
            "usage": usage,
        }

    def generate_with_usage(self, prompt: str) -> dict[str, Any]:
        client = self._get_client()
        response = client.invoke(prompt)
        text = self._extract_text(response.content)
        usage = self._extract_usage(response)
        return {
            "text": text,
            "model": self.model_name,
            "usage": usage,
        }

    def generate_json(self, prompt: str) -> dict[str, Any]:
        result = self.generate_with_usage(prompt)
        raw = result["text"].strip()
        parsed = _parse_json_object(raw)
        return {
            "data": parsed,
            "raw_text": raw,
            "model": result["model"],
            "usage": result["usage"],
        }


def _parse_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    try:
        obj = json.loads(cleaned)
        if isinstance(obj, dict):
            return obj
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            obj = json.loads(cleaned[start : end + 1])
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            pass
    raise ValueError(f"Model did not return valid JSON object: {text[:300]}")
