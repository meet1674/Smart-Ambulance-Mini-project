#!/usr/bin/env python3
"""
Standalone ML Model Training Script
Run: python train_models.py
Trains and saves ETA prediction + Priority classification models.
"""

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.metrics import mean_absolute_error, accuracy_score, classification_report
import joblib, os, time

MODEL_PATH = "./app/ml/saved_models"
os.makedirs(MODEL_PATH, exist_ok=True)

np.random.seed(42)
N = 8000
print("=" * 60)
print("  SMART AMBULANCE ML MODEL TRAINING")
print("=" * 60)

# ─── GENERATE ETA TRAINING DATA ──────────────────────────────
print("\n[1/4] Generating ETA training data...")
data_eta = []
for _ in range(N):
    dist = np.random.uniform(0.5, 15.0)
    speed = np.random.uniform(20, 80)
    density = np.random.uniform(0, 1)
    hour = np.random.uniform(0, 24)
    peak = 1 if (7 <= hour <= 9 or 17 <= hour <= 19) else 0
    weather = np.random.uniform(0.7, 1.0)
    n_inter = max(1, int(dist / 0.8))
    signal_overhead = n_inter * np.random.uniform(10, 45)
    eff_speed = max(5, speed * (1 - 0.6 * density) * weather)
    eta = (dist / eff_speed) * 3600 + signal_overhead * (1 + 0.5 * peak)
    eta = max(30, eta + np.random.normal(0, 15))
    data_eta.append([dist, density, speed, hour, peak, weather, n_inter, eta])

df_eta = pd.DataFrame(data_eta, columns=[
    "distance_km","traffic_density","base_speed","time_of_day",
    "is_peak_hour","weather_factor","num_intersections","eta_seconds"
])

# ─── GENERATE PRIORITY TRAINING DATA ─────────────────────────
print("[2/4] Generating Priority training data...")
data_prio = []
for _ in range(N):
    dist = np.random.uniform(0.1, 5.0)
    crit = np.random.randint(1, 11)
    density = np.random.uniform(0, 1)
    importance = np.random.uniform(0, 1)
    competing = np.random.randint(0, 4)
    time_d = np.random.uniform(0, 600)
    score = (10 - dist) * 0.3 + crit * 0.35 + (1 - density) * 0.15 + importance * 0.1 + (time_d/60) * 0.1
    score -= competing * 0.5
    if score >= 7: priority = 3
    elif score >= 4: priority = 2
    else: priority = 1
    data_prio.append([dist, crit, density, importance, competing, time_d, priority])

df_prio = pd.DataFrame(data_prio, columns=[
    "ambulance_distance","patient_criticality","traffic_density",
    "intersection_importance","competing_ambulances","time_since_dispatch","priority"
])

# ─── TRAIN ETA MODEL ─────────────────────────────────────────
print("[3/4] Training Gradient Boosting ETA Model...")
t0 = time.time()
X_eta = df_eta.drop("eta_seconds", axis=1)
y_eta = df_eta["eta_seconds"]
scaler_eta = StandardScaler()
X_scaled = scaler_eta.fit_transform(X_eta)
Xtr, Xte, ytr, yte = train_test_split(X_scaled, y_eta, test_size=0.2, random_state=42)

eta_model = GradientBoostingRegressor(
    n_estimators=200, learning_rate=0.05, max_depth=5,
    subsample=0.8, random_state=42
)
eta_model.fit(Xtr, ytr)
preds = eta_model.predict(Xte)
mae = mean_absolute_error(yte, preds)
eta_acc = max(0, 1 - mae / yte.mean())
print(f"   ✅ ETA Model | MAE: {mae:.2f}s | Accuracy: {eta_acc:.4f} | Time: {time.time()-t0:.1f}s")

# Feature importance
feat_names = X_eta.columns.tolist()
importances = eta_model.feature_importances_
print("   Feature importances:")
for name, imp in sorted(zip(feat_names, importances), key=lambda x: -x[1]):
    bar = "█" * int(imp * 40)
    print(f"     {name:<25} {bar} {imp:.3f}")

# ─── TRAIN PRIORITY MODEL ─────────────────────────────────────
print("\n[4/4] Training Random Forest Priority Model...")
t0 = time.time()
X_prio = df_prio.drop("priority", axis=1)
y_prio = df_prio["priority"]
scaler_prio = StandardScaler()
Xp_scaled = scaler_prio.fit_transform(X_prio)
Xtr_p, Xte_p, ytr_p, yte_p = train_test_split(Xp_scaled, y_prio, test_size=0.2, random_state=42)

prio_model = RandomForestClassifier(
    n_estimators=150, max_depth=8, random_state=42, n_jobs=-1, class_weight="balanced"
)
prio_model.fit(Xtr_p, ytr_p)
preds_p = prio_model.predict(Xte_p)
prio_acc = accuracy_score(yte_p, preds_p)
print(f"   ✅ Priority Model | Accuracy: {prio_acc:.4f} | Time: {time.time()-t0:.1f}s")
print("\n   Classification Report:")
print(classification_report(yte_p, preds_p, target_names=["LOW","MEDIUM","HIGH"], indent=5))

# ─── SAVE MODELS ─────────────────────────────────────────────
print("Saving models to disk...")
joblib.dump(eta_model,   f"{MODEL_PATH}/eta_model.pkl")
joblib.dump(prio_model,  f"{MODEL_PATH}/priority_model.pkl")
joblib.dump(scaler_eta,  f"{MODEL_PATH}/scaler_eta.pkl")
joblib.dump(scaler_prio, f"{MODEL_PATH}/scaler_priority.pkl")

print("\n" + "=" * 60)
print(f"  ✅ ALL MODELS SAVED TO {MODEL_PATH}/")
print(f"  ETA Accuracy:      {eta_acc:.4f}")
print(f"  Priority Accuracy: {prio_acc:.4f}")
print("=" * 60)