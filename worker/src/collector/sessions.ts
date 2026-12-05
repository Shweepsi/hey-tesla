import { distanceM } from "../places";

export interface Observation {
  at: number;
  charging: boolean;
  /** Câble branché (tout état sauf « Disconnected »). */
  plugged: boolean;
  energyAddedKwh: number;
  batteryLevel: number;
  lat: number | null;
  lon: number | null;
  fastCharger: boolean;
}

export interface OpenSession {
  id: number;
  energyAddedKwh: number;
  batteryEnd: number | null;
  lat: number | null;
  lon: number | null;
}

/** `at: null` → la fin retenue est la dernière observation en charge (`last_seen_at`). */
export type SessionAction =
  | { kind: "open"; obs: Observation }
  | { kind: "update"; id: number; obs: Observation }
  | { kind: "close"; id: number; obs: Observation | null; endObserved: boolean; at: number | null };

export const SAME_PLACE_M = 200;
const BATTERY_TOLERANCE = 1;

/**
 * charge_energy_added cumule toute la session tant que la voiture reste branchée (pauses comprises)
 * et reste lisible après la fin. Une autre session est reconnue à un compteur plus petit, une
 * batterie plus basse que la fin connue, ou une position différente.
 */
function isOtherSession(open: OpenSession, obs: Observation): boolean {
  if (obs.energyAddedKwh < open.energyAddedKwh) return true;
  if (open.batteryEnd !== null && obs.batteryLevel < open.batteryEnd - BATTERY_TOLERANCE) return true;
  if (open.lat !== null && open.lon !== null && obs.lat !== null && obs.lon !== null) {
    if (distanceM(open.lat, open.lon, obs.lat, obs.lon) > SAME_PLACE_M) return true;
  }
  return false;
}

export function decide(open: OpenSession | null, obs: Observation): SessionAction[] {
  if (!open) return obs.charging ? [{ kind: "open", obs }] : [];

  if (isOtherSession(open, obs)) {
    const close: SessionAction = { kind: "close", id: open.id, obs: null, endObserved: false, at: null };
    const startsNew = obs.charging || (obs.plugged && obs.energyAddedKwh > 0);
    return startsNew ? [close, { kind: "open", obs }] : [close];
  }
  if (obs.plugged) return [{ kind: "update", id: open.id, obs }];
  return [{ kind: "close", id: open.id, obs, endObserved: true, at: null }];
}
