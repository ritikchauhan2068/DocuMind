from fastapi import APIRouter, Query

from app.core.pricing import MODEL_PRICING_USD_PER_1M, PRICING_EFFECTIVE_DATE
from app.services.resource_monitor import get_system_snapshot, resource_metrics_store

router = APIRouter(prefix="/resources", tags=["Resource Intelligence"])


@router.get("/analytics")
def get_resource_analytics(
    range: str = Query(default="7d", pattern="^(last_execution|24h|7d|30d|custom)$"),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
):
    return resource_metrics_store.get_analytics(
        range_key=range,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/current")
def get_current_resources():
    return get_system_snapshot()


@router.get("/pricing")
def get_pricing_table():
    return {
        "effective_date": PRICING_EFFECTIVE_DATE,
        "models": MODEL_PRICING_USD_PER_1M,
    }
