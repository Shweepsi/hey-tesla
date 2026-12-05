export interface Observation {
  at: number;
  charging: boolean;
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
}

export type SessionAction =
  | { kind: "open"; obs: Observation }
  | { kind: "update"; id: number; obs: Observation }
  | { kind: "close"; id: number; obs: Observation | null; endObserved: boolean; at: number };

/**
 * charge_energy_added est cumulatif pendant une session et reste lisible après la fin.
 * Une valeur plus petite que la dernière vue signifie qu'une autre session a commencé entre-temps.
 */
export function decide(open: OpenSession | null, obs: Observation): SessionAction[] {
  if (!open) return obs.charging ? [{ kind: "open", obs }] : [];
  const sameSession = obs.energyAddedKwh >= open.energyAddedKwh;
  if (obs.charging) {
    return sameSession
      ? [{ kind: "update", id: open.id, obs }]
      : [{ kind: "close", id: open.id, obs: null, endObserved: false, at: obs.at }, { kind: "open", obs }];
  }
  return sameSession
    ? [{ kind: "close", id: open.id, obs, endObserved: true, at: obs.at }]
    : [{ kind: "close", id: open.id, obs: null, endObserved: false, at: obs.at }];
}
