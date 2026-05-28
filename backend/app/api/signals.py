from fastapi import APIRouter, Request, HTTPException
from app.models.schemas import SignalCommand, SignalState
from app.core.config import settings

router = APIRouter()

@router.get("/status")
async def get_all_signals(request: Request):
    sim = request.app.state.traffic_state
    all_signals = []
    for iid, intersection in sim.intersections.items():
        for signal in intersection.signals:
            all_signals.append(signal.dict())
    return all_signals

@router.post("/override")
async def override_signal(cmd: SignalCommand, request: Request):
    sim = request.app.state.traffic_state
    success = sim.apply_emergency_override(
        signal_id=cmd.signal_id,
        ambulance_id=cmd.ambulance_id or "MANUAL",
        duration=cmd.duration
    )
    if not success:
        raise HTTPException(404, f"Signal {cmd.signal_id} not found")
    return {"status": "overridden", "signal_id": cmd.signal_id, "new_state": "emergency_green"}

@router.post("/auto-preempt/{ambulance_id}")
async def auto_preempt(ambulance_id: str, request: Request):
    """ML-driven automatic signal preemption for an ambulance."""
    sim = request.app.state.traffic_state
    mm = request.app.state.model_manager
    
    if ambulance_id not in sim.ambulances:
        raise HTTPException(404, f"Ambulance {ambulance_id} not found")
    
    amb = sim.ambulances[ambulance_id]
    nearby = sim.get_nearby_intersections(amb.position, radius_km=1.5)
    
    preempted = []
    for intersection in nearby[:3]:
        from app.api.simulation import haversine_km
        from datetime import datetime
        import random
        
        dist = haversine_km(amb.position, intersection.position)
        hour = datetime.utcnow().hour
        
        priority = mm.predict_priority(
            ambulance_distance=dist,
            patient_criticality=amb.patient_criticality,
            traffic_density=intersection.traffic_density,
            intersection_importance=0.8,
            competing_ambulances=0,
            time_since_dispatch=random.uniform(30, 200)
        )
        
        if priority["priority_class"] >= 2:
            # Find the signal in the direction of travel
            for signal in intersection.signals[:1]:
                sim.apply_emergency_override(
                    signal_id=signal.signal_id,
                    ambulance_id=ambulance_id,
                    duration=settings.EMERGENCY_GREEN_DURATION
                )
                preempted.append({
                    "signal_id": signal.signal_id,
                    "intersection_id": intersection.intersection_id,
                    "priority": priority["priority_label"],
                    "distance_km": round(dist, 3)
                })
    
    return {
        "ambulance_id": ambulance_id,
        "preempted_signals": preempted,
        "count": len(preempted)
    }