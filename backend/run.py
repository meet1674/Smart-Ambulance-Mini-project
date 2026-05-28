#!/usr/bin/env python3
"""
Smart Ambulance System - Backend Startup Script
Run: python run.py
Requires: pip install -r requirements.txt
"""
import subprocess
import sys
import os

def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    print("🚑 Starting Smart Ambulance Priority System Backend...")
    print("📦 Installing dependencies...")
    subprocess.run([sys.executable, "-m", "pip", "install", "-r", "requirements.txt", "-q"])
    print("🚀 Launching FastAPI server on http://localhost:8000")
    print("📖 API Docs: http://localhost:8000/docs")
    subprocess.run([sys.executable, "-m", "uvicorn", "app.main:app", "--reload", "--host", "0.0.0.0", "--port", "8000"])

if __name__ == "__main__":
    main()