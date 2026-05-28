from pydantic import BaseModel, Field
from typing import Optional, List, Literal
from datetime import datetime
from enum import Enum

class SignalState(str, Enum):
    RED = "red"
    YELLOW = "yellow"
    GREEN = "green"
    EMERGENCY_GREEN = "emergency_green"

class AmbulanceStatus(str, Enum):
    IDLE = "idle"
    DISPATCHED = "dispatched"
    EN_ROUTE = "en_route"
    ARRIVED = "arrived"

class Coordinate(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)

class AmbulanceLocation(BaseModel):
    ambulance_id: str
    position: Coordinate
    destination: Coordinate
    speed: float = Field(default=40.0, ge=0, le=120)  # km/h
    status: AmbulanceStatus = AmbulanceStatus.EN_ROUTE
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    patient_criticality: int = Field(default=5, ge=1, le=10)  # 1-10 scale

class TrafficDensity(BaseModel):
    intersection_id: str
    density: float = Field(..., ge=0, le=1)  # 0=empty, 1=gridlock
    vehicle_count: int
    avg_speed: float  # km/h
    timestamp: datetime = Field(default_factory=datetime.utcnow)

class SignalStatus(BaseModel):
    signal_id: str
    intersection_id: str
    direction: str  # N, S, E, W
    state: SignalState
    time_remaining: int  # seconds
    priority_score: float = Field(default=0.0, ge=0, le=1)
    is_emergency_active: bool = False
    position: Coordinate

class ETAPrediction(BaseModel):
    ambulance_id: str
    intersection_id: str
    predicted_eta_seconds: float
    confidence: float
    distance_km: float
    current_traffic_factor: float
    priority_score: float

class SignalCommand(BaseModel):
    signal_id: str
    new_state: SignalState
    duration: int
    reason: str
    ambulance_id: Optional[str] = None

class SystemStats(BaseModel):
    active_ambulances: int
    signals_overridden: int
    avg_response_improvement: float  # minutes saved
    total_emergencies_handled: int
    model_accuracy: float
    uptime_seconds: float

class IntersectionState(BaseModel):
    intersection_id: str
    position: Coordinate
    signals: List[SignalStatus]
    traffic_density: float
    has_emergency: bool = False
    row: int
    col: int