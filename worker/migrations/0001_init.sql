CREATE TABLE tokens (id INTEGER PRIMARY KEY CHECK (id = 1), access_token TEXT, refresh_token TEXT, expires_at INTEGER, needs_reauth INTEGER NOT NULL DEFAULT 0);
CREATE TABLE poller_state (id INTEGER PRIMARY KEY CHECK (id = 1), month TEXT NOT NULL, api_calls INTEGER NOT NULL DEFAULT 0, last_data_read_at INTEGER, last_vehicle_state TEXT, last_error TEXT);
CREATE TABLE places (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, radius_m INTEGER NOT NULL DEFAULT 150, price_per_kwh REAL);
CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, last_seen_at INTEGER NOT NULL, lat REAL, lon REAL, battery_start INTEGER, battery_end INTEGER, energy_added_kwh REAL NOT NULL DEFAULT 0, charger_type TEXT NOT NULL CHECK (charger_type IN ('ac','dc')), end_observed INTEGER NOT NULL DEFAULT 1);
CREATE INDEX sessions_started ON sessions(started_at);
