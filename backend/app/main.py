from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import asyncio

from app.api import ambulance, traffic, signals, simulation
from app.core.config import settings
from app.ml.model_manager import ModelManager

model_manager = ModelManager()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    print("🚑 Smart Ambulance System starting...")
    model_manager.load_or_train()
    app.state.model_manager = model_manager
    app.state.traffic_state = simulation.TrafficSimulation()
    print("✅ ML Models loaded. System ready.")
    yield
    # Shutdown
    print("System shutting down.")

app = FastAPI(
    title="Smart Ambulance Priority System",
    description="ML-powered emergency vehicle traffic signal control",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(ambulance.router, prefix="/api/ambulance", tags=["Ambulance"])
app.include_router(traffic.router, prefix="/api/traffic", tags=["Traffic"])
app.include_router(signals.router, prefix="/api/signals", tags=["Signals"])
app.include_router(simulation.router, prefix="/api/simulation", tags=["Simulation"])

@app.get("/")
async def root():
    return {
        "system": "Smart Ambulance Priority & Traffic Signal Control",
        "status": "operational",
        "version": "1.0.0",
        "ml_status": "loaded"
    }

@app.get("/health")
async def health():
    return {"status": "healthy", "models": model_manager.get_status()}