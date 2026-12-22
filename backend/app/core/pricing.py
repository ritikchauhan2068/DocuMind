from typing import Any

PRICING_EFFECTIVE_DATE = "2026-01-01"

# USD per 1M tokens. Kept separate from business logic.
MODEL_PRICING_USD_PER_1M: dict[str, dict[str, Any]] = {
    "gemini-3.5-flash": {
        "input": 0.15,
        "output": 0.60,
        "embedding": 0.0,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "gemini-2.5-flash": {
        "input": 0.15,
        "output": 0.60,
        "embedding": 0.0,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "gemini-2.5-pro": {
        "input": 1.25,
        "output": 5.00,
        "embedding": 0.0,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "gemini-2.0-flash": {
        "input": 0.10,
        "output": 0.40,
        "embedding": 0.0,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "gemini-embedding-001": {
        "input": 0.0,
        "output": 0.0,
        "embedding": 0.15,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "nvidia/nv-embedqa-e5-v5": {
        "input": 0.0,
        "output": 0.0,
        "embedding": None,  # Pricing depends on NVIDIA NIM tier/credits
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
    "nvidia/llama-3.2-nv-embedqa-1b-v2": {
        "input": 0.0,
        "output": 0.0,
        "embedding": None,
        "effective_date": PRICING_EFFECTIVE_DATE,
    },
}


def calculate_execution_cost(
    llm_model: str,
    input_tokens: int,
    output_tokens: int,
    embedding_model: str | None = None,
    embedding_tokens: int = 0,
) -> dict[str, Any]:
    """
    Calculate estimated API cost from token counts and configured pricing.
    Never displays $0 as proof of free usage when pricing is unavailable.
    """
    llm_rate = MODEL_PRICING_USD_PER_1M.get(llm_model)
    emb_rate = MODEL_PRICING_USD_PER_1M.get(embedding_model or "")

    llm_cost: float | None = None
    if llm_rate and llm_rate.get("input") is not None and llm_rate.get("output") is not None:
        llm_cost = (input_tokens / 1_000_000) * float(llm_rate["input"]) + (
            output_tokens / 1_000_000
        ) * float(llm_rate["output"])

    emb_cost: float | None = 0.0 if embedding_tokens == 0 else None
    if embedding_tokens > 0 and emb_rate and emb_rate.get("embedding") is not None:
        emb_cost = (embedding_tokens / 1_000_000) * float(emb_rate["embedding"])

    if llm_cost is None and emb_cost is None:
        return {
            "status": "unknown",
            "billing_mode": "unknown_cost",
            "estimated_usd": None,
            "llm_cost_usd": None,
            "embedding_cost_usd": None,
            "effective_date": None,
            "note": "Provider pricing unavailable for selected model(s).",
        }

    total = (llm_cost or 0.0) + (emb_cost or 0.0)
    partial = (llm_cost is None and (input_tokens > 0 or output_tokens > 0)) or (
        emb_cost is None and embedding_tokens > 0
    )
    return {
        "status": "estimated" if not partial else "partial_estimate",
        "billing_mode": "estimated_api_cost",
        "estimated_usd": round(total, 6),
        "llm_cost_usd": round(llm_cost, 6) if llm_cost is not None else None,
        "embedding_cost_usd": round(emb_cost, 6) if emb_cost is not None else None,
        "effective_date": PRICING_EFFECTIVE_DATE,
        "note": "Estimated from token usage and configured model rates (not live billing data).",
    }
