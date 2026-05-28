from fastapi import APIRouter, HTTPException, Request
from typing import List
import math, time, random
from datetime import datetime

from app.models.schemas import AmbulanceLocation, ETAPrediction, AmbulanceStatus, Coordinate
from app.api.simulation import haversine_km, grid_coord, GRID_SIZE

router = APIRouter()

@router.get("/list", response_model=List[dict])
async def list_ambulances(request: Request):
    sim = request.app.state.traffic_state
    return [a.dict() for a in sim.ambulances.values()]

@router.post("/update-location")
async def update_location(data: AmbulanceLocation, request: Request):
    sim = request.app.state.traffic_state
    sim.ambulances[data.ambulance_id] = data
    return {"status": "updated", "ambulance_id": data.ambulance_id}

@router.get("/predict-eta/{ambulance_id}")
async def predict_eta(ambulance_id: str, request: Request):
    sim = request.app.state.traffic_state
    mm = request.app.state.model_manager
    
    if ambulance_id not in sim.ambulances:
        raise HTTPException(404, f"Ambulance {ambulance_id} not found")
    
    amb = sim.ambulances[ambulance_id]
    nearby = sim.get_nearby_intersections(amb.position, radius_km=3.0)
    
    results = []
    hour = datetime.utcnow().hour
    for intersection in nearby[:5]:
        dist = haversine_km(amb.position, intersection.position)
        n_intersections = max(1, int(dist / 0.8))
        
        prediction = mm.predict_eta(
            distance_km=dist,
            traffic_density=intersection.traffic_density,
            speed=amb.speed,
            time_of_day=float(hour),
            num_intersections=n_intersections
        )
        
        priority_pred = mm.predict_priority(
            ambulance_distance=dist,
            patient_criticality=amb.patient_criticality,
            traffic_density=intersection.traffic_density,
            intersection_importance=0.7,
            competing_ambulances=max(0, len(sim.ambulances) - 1),
            time_since_dispatch=random.uniform(30, 300)
        )
        
        results.append({
            "ambulance_id": ambulance_id,
            "intersection_id": intersection.intersection_id,
            "predicted_eta_seconds": round(prediction["eta_seconds"], 1),
            "confidence": prediction["confidence"],
            "distance_km": round(dist, 3),
            "traffic_factor": prediction["traffic_factor"],
            "priority_score": priority_pred["priority_score"],
            "priority_label": priority_pred["priority_label"],
            "should_preempt": priority_pred["priority_class"] >= 2
        })
    
    return {"ambulance_id": ambulance_id, "predictions": results}

@router.get("/dispatch")
async def dispatch_ambulance(request: Request):
    """Dispatch a new emergency ambulance."""
    sim = request.app.state.traffic_state
    aid = f"AMB_{int(time.time()) % 10000:04d}"
    r1, c1 = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
    r2, c2 = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
    
    sim.ambulances[aid] = AmbulanceLocation(
        ambulance_id=aid,
        position=grid_coord(r1, c1),
        destination=grid_coord(r2, c2),
        speed=random.uniform(40, 65),
        status=AmbulanceStatus.EN_ROUTE,
        patient_criticality=random.randint(7, 10)
    )
    sim.stats["total_emergencies"] += 1
    return {"status": "dispatched", "ambulance_id": aid}