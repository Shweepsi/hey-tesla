import { distanceM } from "../places";

export interface Observation {
  at: number;
  charging: boolean;
  /** Câble branché (tout état sauf « Disconnected »). */
  plugged: boolean;
  /** Charge terminée (limite atteinte), câble encore branché. */
  complete: boolean;
  energyAddedKwh: number;
  batteryLevel: number;
  lat: number | null;
  lon: number | null;
  fastCharger: boolean;
}

/** Dernière session connue de la voiture, ouverte ou non. */
export interface LastSession {
  id: number;
  open: boolean;
  energyAddedKwh: number;
  batteryEnd: number | null;
  lat: number | null;
  lon: number | null;
}

/** `at: null` → la fin retenue est la dernière observation en charge (`last_seen_at`). */
export type SessionAction =
  | { kind: "open"; obs: Observation }
  | { kind: "update"; id: number; obs: Observation }
  | { kind: "reopen"; id: number; obs: Observation }
  | { kind: "close"; id: number; obs: Observation | null; endObserved: boolean; at: number | null };

export const SAME_PLACE_M = 200;
/** Câble branché, le préchauffage peut vider un peu la batterie avant que la charge reprenne. */
const BATTERY_TOLERANCE = 5;
/** Une fois la charge terminée, la voiture peut relire son compteur un peu plus bas (44,06 → 44,0). */
const COUNTER_TOLERANCE_KWH = 0.5;
/** Le compteur redescend avec la batterie : au plus ~0,8 kWh par % perdu (grande batterie). */
const COUNTER_DROP_PER_PERCENT_KWH = 0.8;

/**
 * charge_energy_added cumule toute la recharge (pauses et coupures comprises) et reste lisible après
 * la fin ; la voiture ne le remet à zéro qu'au début d'une nouvelle recharge. Une autre recharge est
 * reconnue à une batterie nettement plus basse que la fin connue, à un compteur plus petit que ne
 * l'explique la batterie perdue, ou à une position différente.
 */
function isOtherSession(last: LastSession, obs: Observation): boolean {
  const lostPercent = last.batteryEnd === null ? 0 : Math.max(0, last.batteryEnd - obs.batteryLevel);
  if (lostPercent > BATTERY_TOLERANCE) return true;
  const counterDrop = last.energyAddedKwh - obs.energyAddedKwh;
  if (counterDrop > COUNTER_TOLERANCE_KWH + lostPercent * COUNTER_DROP_PER_PERCENT_KWH) return true;
  if (last.lat !== null && last.lon !== null && obs.lat !== null && obs.lon !== null) {
    if (distanceM(last.lat, last.lon, obs.lat, obs.lon) > SAME_PLACE_M) return true;
  }
  return false;
}

export function decide(last: LastSession | null, obs: Observation): SessionAction[] {
  if (!last?.open) {
    if (!obs.charging) return [];
    // Compteur non remis à zéro : la recharge reprend après une coupure (mise à jour logicielle de
    // la voiture, « Disconnected » passager…). On rouvre la session au lieu d'en compter une seconde.
    if (last && !isOtherSession(last, obs)) return [{ kind: "reopen", id: last.id, obs }];
    return [{ kind: "open", obs }];
  }

  if (isOtherSession(last, obs)) {
    const close: SessionAction = { kind: "close", id: last.id, obs: null, endObserved: false, at: null };
    const startsNew = obs.charging || (obs.plugged && obs.energyAddedKwh > 0);
    return startsNew ? [close, { kind: "open", obs }] : [close];
  }
  // Débranchée, ou charge terminée câble encore branché : fin = dernière observation en charge.
  if (!obs.plugged || obs.complete) return [{ kind: "close", id: last.id, obs, endObserved: true, at: null }];
  return [{ kind: "update", id: last.id, obs }];
}
