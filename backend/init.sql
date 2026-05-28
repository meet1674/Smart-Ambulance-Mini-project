-- Smart Ambulance System Database Schema

CREATE TABLE IF NOT EXISTS ambulances (
    id          VARCHAR(20) PRIMARY KEY,
    status      VARCHAR(20) NOT NULL DEFAULT 'idle',
    speed       FLOAT,
    criticality INT CHECK (criticality BETWEEN 1 AND 10),
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ambulance_locations (
    id             SERIAL PRIMARY KEY,
    ambulance_id   VARCHAR(20) REFERENCES ambulances(id),
    lat            FLOAT NOT NULL,
    lng            FLOAT NOT NULL,
    dest_lat       FLOAT,
    dest_lng       FLOAT,
    recorded_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS intersections (
    id          VARCHAR(20) PRIMARY KEY,
    grid_row    INT NOT NULL,
    grid_col    INT NOT NULL,
    lat         FLOAT NOT NULL,
    lng         FLOAT NOT NULL
);

CREATE TABLE IF NOT EXISTS signal_events (
    id              SERIAL PRIMARY KEY,
    signal_id       VARCHAR(30) NOT NULL,
    intersection_id VARCHAR(20),
    prev_state      VARCHAR(20),
    new_state       VARCHAR(20),
    ambulance_id    VARCHAR(20),
    priority_score  FLOAT,
    triggered_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS traffic_logs (
    id              SERIAL PRIMARY KEY,
    intersection_id VARCHAR(20),
    density         FLOAT,
    vehicle_count   INT,
    avg_speed       FLOAT,
    logged_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ml_predictions (
    id              SERIAL PRIMARY KEY,
    ambulance_id    VARCHAR(20),
    intersection_id VARCHAR(20),
    predicted_eta   FLOAT,
    actual_eta      FLOAT,
    confidence      FLOAT,
    priority_score  FLOAT,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_ambulance_locations_amb ON ambulance_locations(ambulance_id);
CREATE INDEX IF NOT EXISTS idx_signal_events_time ON signal_events(triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_logs_time ON traffic_logs(logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_ml_predictions_amb ON ml_predictions(ambulance_id);

-- Seed initial ambulances
INSERT INTO ambulances (id, status, criticality) VALUES
    ('AMB_001', 'en_route', 9),
    ('AMB_002', 'en_route', 6),
    ('AMB_003', 'en_route', 8)
ON CONFLICT DO NOTHING;

-- Seed intersections
DO $$
DECLARE
    r INT; c INT;
BEGIN
    FOR r IN 0..5 LOOP
        FOR c IN 0..5 LOOP
            INSERT INTO intersections (id, grid_row, grid_col, lat, lng)
            VALUES (
                'INT_' || r || '_' || c, r, c,
                22.7196 + r * 0.008,
                75.8577 + c * 0.010
            ) ON CONFLICT DO NOTHING;
        END LOOP;
    END LOOP;
END $$;