import { describe, expect, it } from "vitest";
import { decide, type Observation } from "../src/collector/sessions";

const obs = (o: Partial<Observation>): Observation => ({
  at: 1000, charging: false, energyAddedKwh: 0, batteryLevel: 50, lat: 48.8, lon: 2.3, fastCharger: false, ...o,
});

describe("decide", () => {
  it("ouvre une session quand la charge commence", () => {
    const o = obs({ charging: true, energyAddedKwh: 0.4 });
    expect(decide(null, o)).toEqual([{ kind: "open", obs: o }]);
  });

  it("ne fait rien sans session ni charge", () => {
    expect(decide(null, obs({}))).toEqual([]);
  });

  it("met à jour une session en cours", () => {
    const o = obs({ charging: true, energyAddedKwh: 7.9 });
    expect(decide({ id: 3, energyAddedKwh: 3.2, batteryEnd: 55 }, o)).toEqual([{ kind: "update", id: 3, obs: o }]);
  });

  it("ferme avec la valeur lue quand la charge est finie", () => {
    const o = obs({ at: 5000, charging: false, energyAddedKwh: 9.4 });
    expect(decide({ id: 3, energyAddedKwh: 7.9, batteryEnd: 70 }, o)).toEqual([
      { kind: "close", id: 3, obs: o, endObserved: true, at: 5000 },
    ]);
  });

  it("nouvelle charge démarrée pendant le sommeil : ferme l'ancienne sans fin observée et en ouvre une", () => {
    const o = obs({ at: 9000, charging: true, energyAddedKwh: 2.1 });
    expect(decide({ id: 7, energyAddedKwh: 18.5, batteryEnd: 80 }, o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: 9000 },
      { kind: "open", obs: o },
    ]);
  });

  it("plus en charge avec un compteur remis à zéro : ferme sans fin observée", () => {
    const o = obs({ at: 9000, charging: false, energyAddedKwh: 1.0 });
    expect(decide({ id: 7, energyAddedKwh: 18.5, batteryEnd: 80 }, o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: 9000 },
    ]);
  });
});
