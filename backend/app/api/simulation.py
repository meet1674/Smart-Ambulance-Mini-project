from fastapi import APIRouter
from typing import Dict, List, Optional
import math, time, random, asyncio
from datetime import datetime

from app.models.schemas import (
    IntersectionState, SignalStatus, SignalState, 
    Coordinate, AmbulanceLocation, AmbulanceStatus
)
from app.core.config import settings

router = APIRouter()

# ─── City Grid Constants ────────────────────────────────────────
GRID_SIZE = settings.GRID_SIZE
BASE_LAT, BASE_LNG = 22.7196, 75.8577  # Indore, India
LAT_STEP, LNG_STEP = 0.008, 0.010

STREET_NAMES = [
    "MG Road", "AB Road", "Palasia", "Vijay Nagar", "Ring Road",
    "Sapna Sangeeta", "Mahatma Gandhi Marg", "Nehru Marg"
]

def grid_coord(row: int, col: int) -> Coordinate:
    return Coordinate(
        lat=BASE_LAT + row * LAT_STEP,
        lng=BASE_LNG + col * LNG_STEP
    )

def haversine_km(a: Coordinate, b: Coordinate) -> float:
    R = 6371.0
    dlat = math.radians(b.lat - a.lat)
    dlng = math.radians(b.lng - a.lng)
    s = math.sin(dlat/2)**2 + math.cos(math.radians(a.lat)) * math.cos(math.radians(b.lat)) * math.sin(dlng/2)**2
    return R * 2 * math.atan2(math.sqrt(s), math.sqrt(1-s))


class TrafficSimulation:
    def __init__(self):
        self.intersections: Dict[str, IntersectionState] = {}
        self.ambulances: Dict[str, AmbulanceLocation] = {}
        self.signal_timer: Dict[str, float] = {}
        self.emergency_active: Dict[str, str] = {}  # signal_id -> ambulance_id
        self.stats = {
            "total_emergencies": 0,
            "signals_overridden": 0,
            "minutes_saved": 0.0,
            "start_time": time.time()
        }
        self._init_grid()
        self._spawn_demo_ambulances()

    def _init_grid(self):
        """Create a GRID_SIZE x GRID_SIZE city intersection grid."""
        directions = ["N", "S", "E", "W"]
        for row in range(GRID_SIZE):
            for col in range(GRID_SIZE):
                iid = f"INT_{row}_{col}"
                pos = grid_coord(row, col)
                signals = []
                for d in directions:
                    sid = f"SIG_{row}_{col}_{d}"
                    # Stagger initial states
                    if d in ["N", "S"]:
                        state = SignalState.GREEN if (row + col) % 2 == 0 else SignalState.RED
                    else:
                        state = SignalState.RED if (row + col) % 2 == 0 else SignalState.GREEN
                    signals.append(SignalStatus(
                        signal_id=sid,
                        intersection_id=iid,
                        direction=d,
                        state=state,
                        time_remaining=random.randint(10, 40),
                        priority_score=0.0,
                        is_emergency_active=False,
                        position=pos
                    ))
                    self.signal_timer[sid] = time.time() + random.randint(10, 40)
                
                self.intersections[iid] = IntersectionState(
                    intersection_id=iid,
                    position=pos,
                    signals=signals,
                    traffic_density=random.uniform(0.1, 0.8),
                    has_emergency=False,
                    row=row,
                    col=col
                )

    def _spawn_demo_ambulances(self):
        """Create demo ambulances at various grid positions."""
        configs = [
            ("AMB_001", 0, 0, 5, 4, 8, "critical"),
            ("AMB_002", 5, 0, 1, 5, 6, "urgent"),
            ("AMB_003", 2, 2, 4, 3, 9, "critical"),
        ]
        for aid, sr, sc, dr, dc, crit, _ in configs:
            self.ambulances[aid] = AmbulanceLocation(
                ambulance_id=aid,
                position=grid_coord(sr, sc),
                destination=grid_coord(dr, dc),
                speed=random.uniform(35, 55),
                status=AmbulanceStatus.EN_ROUTE,
                patient_criticality=crit
            )

    def tick(self):
        """Advance simulation by one time step."""
        now = time.time()
        
        # Update signal timers
        for iid, intersection in self.intersections.items():
            new_density = intersection.traffic_density + random.uniform(-0.05, 0.05)
            intersection.traffic_density = max(0.05, min(0.95, new_density))
            
            for signal in intersection.signals:
                sid = signal.signal_id
                time_left = self.signal_timer.get(sid, now) - now
                signal.time_remaining = max(0, int(time_left))
                
                if signal.is_emergency_active:
                    continue  # Don't auto-cycle emergency signals
                
                if time_left <= 0:
                    # Cycle signal
                    if signal.state == SignalState.GREEN:
                        signal.state = SignalState.YELLOW
                        self.signal_timer[sid] = now + settings.YELLOW_DURATION
                    elif signal.state == SignalState.YELLOW:
                        signal.state = SignalState.RED
                        self.signal_timer[sid] = now + settings.RED_DURATION
                    else:
                        signal.state = SignalState.GREEN
                        self.signal_timer[sid] = now + settings.GREEN_DURATION
        
        # Move ambulances toward destination
        for aid, amb in self.ambulances.items():
            if amb.status != AmbulanceStatus.EN_ROUTE:
                continue
            
            dest = amb.destination
            pos = amb.position
            dist = haversine_km(pos, dest)
            
            if dist < 0.05:  # Arrived
                amb.status = AmbulanceStatus.ARRIVED
                self._clear_emergency(aid)
                # Reset to new mission after delay
                self._respawn_ambulance(aid)
                continue
            
            # Move toward destination
            speed_km_per_tick = amb.speed / 3600.0  # per second
            ratio = min(1.0, speed_km_per_tick / dist)
            new_lat = pos.lat + (dest.lat - pos.lat) * ratio
            new_lng = pos.lng + (dest.lng - pos.lng) * ratio
            amb.position = Coordinate(lat=new_lat, lng=new_lng)
            amb.timestamp = datetime.utcnow()

    def _respawn_ambulance(self, aid: str):
        """Respawn ambulance at a new random mission."""
        r1, c1 = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
        r2, c2 = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
        self.ambulances[aid] = AmbulanceLocation(
            ambulance_id=aid,
            position=grid_coord(r1, c1),
            destination=grid_coord(r2, c2),
            speed=random.uniform(35, 60),
            status=AmbulanceStatus.EN_ROUTE,
            patient_criticality=random.randint(5, 10)
        )
        self.stats["total_emergencies"] += 1

    def apply_emergency_override(self, signal_id: str, ambulance_id: str, duration: int = 60):
        """Force a signal green for emergency passage."""
        for iid, intersection in self.intersections.items():
            for signal in intersection.signals:
                if signal.signal_id == signal_id:
                    old_state = signal.state
                    signal.state = SignalState.EMERGENCY_GREEN
                    signal.is_emergency_active = True
                    signal.time_remaining = duration
                    self.signal_timer[signal_id] = time.time() + duration
                    self.emergency_active[signal_id] = ambulance_id
                    intersection.has_emergency = True
                    
                    if old_state != SignalState.GREEN:
                        self.stats["signals_overridden"] += 1
                        self.stats["minutes_saved"] += random.uniform(0.5, 2.5)
                    return True
        return False

    def _clear_emergency(self, ambulance_id: str):
        """Clear all emergency overrides for an ambulance."""
        for sid, aid in list(self.emergency_active.items()):
            if aid == ambulance_id:
                for iid, intersection in self.intersections.items():
                    for signal in intersection.signals:
                        if signal.signal_id == sid:
                            signal.is_emergency_active = False
                            signal.state = SignalState.RED
                            self.signal_timer[sid] = time.time() + 5
                            intersection.has_emergency = False
                del self.emergency_active[sid]

    def get_nearby_intersections(self, position: Coordinate, radius_km: float = 2.0) -> List[IntersectionState]:
        """Get intersections within radius of a position."""
        nearby = []
        for iid, intersection in self.intersections.items():
            d = haversine_km(position, intersection.position)
            if d <= radius_km:
                nearby.append((d, intersection))
        nearby.sort(key=lambda x: x[0])
        return [x[1] for x in nearby]

    def get_full_state(self) -> Dict:
        return {
            "intersections": [i.dict() for i in self.intersections.values()],
            "ambulances": [a.dict() for a in self.ambulances.values()],
            "stats": {
                **self.stats,
                "uptime": round(time.time() - self.stats["start_time"], 1)
            },
            "timestamp": datetime.utcnow().isoformat()
        }


# ─── Simulation API Routes ────────────────────────────────────────
@router.get("/state")
async def get_simulation_state(request: None = None):
    from fastapi import Request
    return {"message": "Use /api/simulation/full-state"}

@router.get("/full-state")
async def get_full_state():
    """Returns complete simulation state for dashboard."""
    from app.main import app
    sim: TrafficSimulation = app.state.traffic_state
    sim.tick()
    return sim.get_full_state()

@router.post("/reset")
async def reset_simulation():
    from app.main import app
    app.state.traffic_state = TrafficSimulation()
    return {"status": "reset", "message": "Simulation reset to initial state"}

@router.post("/add-ambulance")
async def add_ambulance(data: dict):
    from app.main import app
    sim: TrafficSimulation = app.state.traffic_state
    aid = f"AMB_{len(sim.ambulances)+1:03d}"
    row_s, col_s = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
    row_d, col_d = random.randint(0, GRID_SIZE-1), random.randint(0, GRID_SIZE-1)
    sim.ambulances[aid] = AmbulanceLocation(
        ambulance_id=aid,
        position=grid_coord(row_s, col_s),
        destination=grid_coord(row_d, col_d),
        speed=random.uniform(40, 60),
        status=AmbulanceStatus.EN_ROUTE,
        patient_criticality=data.get("criticality", 8)
    )
    sim.stats["total_emergencies"] += 1
    return {"ambulance_id": aid, "status": "dispatched"}