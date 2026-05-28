from fastapi import APIRouter, Request
from app.models.schemas import TrafficDensity, SignalCommand, SignalState
import random

router = APIRouter()

@router.get("/density")
async def get_traffic_density(request: Request):
    sim = request.app.state.traffic_state
    return [
        {
            "intersection_id": iid,
            "density": round(i.traffic_density, 3),
            "vehicle_count": int(i.traffic_density * 80),
            "has_emergency": i.has_emergency
        }
        for iid, i in sim.intersections.items()
    ]

@router.get("/stats")
async def get_system_stats(request: Request):
    sim = request.app.state.traffic_state
    mm = request.app.state.model_manager
    stats = sim.stats
    return {
        "active_ambulances": sum(1 for a in sim.ambulances.values() if a.status == "en_route"),
        "signals_overridden": stats["signals_overridden"],
        "avg_response_improvement": round(stats["minutes_saved"], 1),
        "total_emergencies_handled": stats["total_emergencies"],
        "model_accuracy": round((mm.eta_accuracy + mm.priority_accuracy) / 2, 4),
        "uptime_seconds": round(stats.get("uptime", 0), 1),
        "ml_models": mm.get_status()
    }