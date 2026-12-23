import type { Env } from "../env";
import { getAccessToken } from "../tesla/oauth";
import { listVehicles, readVehicle } from "../tesla/api";
import { decide, type LastSession, type SessionAction } from "./sessions";
import { mayCallList, monthKey, rollMonth, shouldReadData, type PollerState } from "./scheduler";

interface StateRow { month: string; api_calls: number; last_data_read_at: number | null; last_vehicle_state: string | null }

async function loadState(env: Env, now: number): Promise<PollerState & { lastVehicleState: string | null }> {
  const row = await env.DB.prepare(
    "SELECT month, api_calls, last_data_read_at, last_vehicle_state FROM poller_state WHERE id = 1",
  ).first<StateRow>();
  const base: PollerState = row
    ? { month: row.month, apiCalls: row.api_calls, lastDataReadAt: row.last_data_read_at }
    : { month: monthKey(now), apiCalls: 0, lastDataReadAt: null };
  return { ...rollMonth(base, now), lastVehicleState: row?.last_vehicle_state ?? null };
}

async function saveState(env: Env, s: PollerState, vehicleState: string | null, error: string | null) {
  await env.DB.prepare(
    `INSERT INTO poller_state (id, month, api_calls, last_data_read_at, last_vehicle_state, last_error)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET month = excluded.month, api_calls = excluded.api_calls,
       last_data_read_at = excluded.last_data_read_at, last_vehicle_state = excluded.last_vehicle_state,
       last_error = excluded.last_error`,
  ).bind(s.month, s.apiCalls, s.lastDataReadAt, vehicleState, error).run();
}

function applyAction(env: Env, vehicleId: string, a: SessionAction): D1PreparedStatement {
  switch (a.kind) {
    case "open":
      return env.DB.prepare(
        `INSERT INTO sessions (vehicle_id, started_at, last_seen_at, lat, lon, battery_start, battery_end, energy_added_kwh, charger_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(vehicleId, a.obs.at, a.obs.at, a.obs.lat, a.obs.lon, a.obs.batteryLevel, a.obs.batteryLevel,
        a.obs.energyAddedKwh, a.obs.fastCharger ? "dc" : "ac");
    // battery_end et energy_added_kwh gardent leur maximum : les deux redescendent ensemble au préchauffage.
    // last_seen_at = dernière observation EN CHARGE : c'est la fin retenue quand la session se ferme.
    case "update":
      return env.DB.prepare(
        "UPDATE sessions SET energy_added_kwh = MAX(energy_added_kwh, ?), battery_end = MAX(COALESCE(battery_end, 0), ?), last_seen_at = CASE WHEN ? THEN ? ELSE last_seen_at END WHERE id = ?",
      ).bind(a.obs.energyAddedKwh, a.obs.batteryLevel, a.obs.charging ? 1 : 0, a.obs.at, a.id);
    // Reprise de la même recharge : début et batterie de départ conservés.
    case "reopen":
      return env.DB.prepare(
        "UPDATE sessions SET ended_at = NULL, end_observed = 1, energy_added_kwh = MAX(energy_added_kwh, ?), battery_end = MAX(COALESCE(battery_end, 0), ?), last_seen_at = ? WHERE id = ?",
      ).bind(a.obs.energyAddedKwh, a.obs.batteryLevel, a.obs.at, a.id);
    case "close":
      return a.obs
        ? env.DB.prepare(
            "UPDATE sessions SET energy_added_kwh = MAX(energy_added_kwh, ?), battery_end = MAX(COALESCE(battery_end, 0), ?), ended_at = COALESCE(?, last_seen_at), end_observed = ? WHERE id = ?",
          ).bind(a.obs.energyAddedKwh, a.obs.batteryLevel, a.at, a.endObserved ? 1 : 0, a.id)
        : env.DB.prepare("UPDATE sessions SET ended_at = COALESCE(?, last_seen_at), end_observed = ? WHERE id = ?")
            .bind(a.at, a.endObserved ? 1 : 0, a.id);
  }
}

export async function runCollector(env: Env, now: number): Promise<void> {
  const state = await loadState(env, now);
  let vehicleState = state.lastVehicleState;
  let error: string | null = null;
  try {
    if (!mayCallList(state)) return;
    const token = await getAccessToken(env, now);
    if (!token) return;

    state.apiCalls++;
    const list = await listVehicles(token);
    if (!list.ok) { error = list.error; return; }
    const vehicle = list.vehicles[0];
    if (!vehicle) { error = "Aucun véhicule"; return; }
    vehicleState = vehicle.state;

    const last = await env.DB.prepare(
      "SELECT id, ended_at, energy_added_kwh, battery_end, lat, lon FROM sessions WHERE vehicle_id = ? ORDER BY id DESC LIMIT 1",
    ).bind(vehicle.id).first<{ id: number; ended_at: number | null; energy_added_kwh: number; battery_end: number | null; lat: number | null; lon: number | null }>();
    const isOpen = last !== null && last.ended_at === null;
    if (!shouldReadData(state, vehicle.state, isOpen, now)) return;

    state.apiCalls++;
    state.lastDataReadAt = now;
    const read = await readVehicle(token, vehicle.id, now);
    if (!read.ok) { error = read.error; return; }

    const lastSession: LastSession | null = last
      ? { id: last.id, open: isOpen, energyAddedKwh: last.energy_added_kwh, batteryEnd: last.battery_end, lat: last.lat, lon: last.lon }
      : null;
    const actions = decide(lastSession, read.obs);
    if (actions.length) await env.DB.batch(actions.map((a) => applyAction(env, vehicle.id, a)));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  } finally {
    await saveState(env, state, vehicleState, error);
  }
}
