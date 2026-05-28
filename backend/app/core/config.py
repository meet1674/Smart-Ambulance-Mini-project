from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    APP_NAME: str = "Smart Ambulance Priority System"
    DEBUG: bool = True
    DATABASE_URL: str = "postgresql://postgres:password@localhost:5432/ambulance_db"
    SECRET_KEY: str = "supersecretkey-change-in-production"
    
    # ML Config
    MODEL_PATH: str = "./app/ml/models"
    RETRAIN_INTERVAL: int = 3600  # seconds
    
    # Simulation Config
    GRID_SIZE: int = 6  # 6x6 intersection grid
    NUM_AMBULANCES: int = 3
    UPDATE_INTERVAL: float = 1.0  # seconds
    
    # Signal timing
    GREEN_DURATION: int = 45   # seconds
    YELLOW_DURATION: int = 5
    RED_DURATION: int = 40
    EMERGENCY_GREEN_DURATION: int = 60
    
    class Config:
        env_file = ".env"

settings = Settings()