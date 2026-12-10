import type { Observation } from "../collector/sessions";
import { FLEET_BASE } from "./config";

type Fail = { ok: false; error: string };

async function get(token: string, path: string): Promise<{ ok: true; body: any } | Fail> {
  const r = await fetch(`${FLEET_BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
  return { ok: true, body: await r.json() };
}

export async function listVehicles(
  token: string,
): Promise<{ ok: true; vehicles: { id: string; state: string }[] } | Fail> {
  const r = await get(token, "/api/1/vehicles");
  if (!r.ok) return r;
  const list = (r.body?.response ?? []) as { id_s?: string; id?: number; state: string }[];
  return { ok: true, vehicles: list.map((v) => ({ id: v.id_s ?? String(v.id), state: v.state })) };
}

export async function readVehicle(token: string, id: string, now: number): Promise<{ ok: true; obs: Observation } | Fail> {
  const r = await get(token, `/api/1/vehicles/${encodeURIComponent(id)}/vehicle_data?endpoints=charge_state%3Blocation_data`);
  if (!r.ok) return r;
  const cs = r.body?.response?.charge_state ?? {};
  const ds = r.body?.response?.drive_state ?? {};
  // Réponse partielle (voiture en mise à jour, par exemple) : rien n'est décidé sur des valeurs absentes.
  if (typeof cs.charging_state !== "string" || typeof cs.battery_level !== "number") {
    return { ok: false, error: "Données de charge absentes" };
  }
  return {
    ok: true,
    obs: {
      at: now,
      charging: cs.charging_state === "Charging",
      plugged: cs.charging_state !== "Disconnected",
      complete: cs.charging_state === "Complete",
      energyAddedKwh: Number(cs.charge_energy_added ?? 0),
      batteryLevel: cs.battery_level,
      fastCharger: cs.fast_charger_present === true,
      lat: typeof ds.latitude === "number" ? ds.latitude : null,
      lon: typeof ds.longitude === "number" ? ds.longitude : null,
    },
  };
}
