import { describe, expect, it } from "vitest";
import { decide, type Observation, type LastSession } from "../src/collector/sessions";

const obs = (o: Partial<Observation>): Observation => ({
  at: 1000, charging: false, plugged: false, complete: false, energyAddedKwh: 0, batteryLevel: 50, lat: 48.85, lon: 2.35, fastCharger: false, ...o,
});
const open = (o: Partial<LastSession> = {}): LastSession => ({ id: 3, open: true, energyAddedKwh: 3.2, batteryEnd: 55, lat: 48.85, lon: 2.35, ...o });

describe("decide", () => {
  it("ouvre une session quand la charge commence", () => {
    const o = obs({ charging: true, plugged: true, energyAddedKwh: 0.4 });
    expect(decide(null, o)).toEqual([{ kind: "open", obs: o }]);
  });

  it("ne fait rien sans session ni charge", () => {
    expect(decide(null, obs({}))).toEqual([]);
    expect(decide(null, obs({ plugged: true, energyAddedKwh: 0 }))).toEqual([]);
  });

  it("met à jour une session en cours", () => {
    const o = obs({ charging: true, plugged: true, energyAddedKwh: 7.9, batteryLevel: 60 });
    expect(decide(open(), o)).toEqual([{ kind: "update", id: 3, obs: o }]);
  });

  it("pause (toujours branchée, plus en charge) : la session reste ouverte", () => {
    const o = obs({ charging: false, plugged: true, energyAddedKwh: 15, batteryLevel: 70 });
    expect(decide(open({ energyAddedKwh: 15, batteryEnd: 70 }), o)).toEqual([{ kind: "update", id: 3, obs: o }]);
  });

  it("pause puis reprise : une seule session, sans double comptage", () => {
    const s = open({ energyAddedKwh: 15, batteryEnd: 70 });
    const resumed = obs({ charging: true, plugged: true, energyAddedKwh: 18, batteryLevel: 75 });
    expect(decide(s, resumed)).toEqual([{ kind: "update", id: 3, obs: resumed }]);
  });

  it("débranchée : ferme avec la valeur lue, fin = dernière observation en charge", () => {
    const o = obs({ at: 5000, energyAddedKwh: 9.4, batteryLevel: 70 });
    expect(decide(open({ energyAddedKwh: 7.9, batteryEnd: 68 }), o)).toEqual([
      { kind: "close", id: 3, obs: o, endObserved: true, at: null },
    ]);
  });

  it("nouvelle charge avec compteur plus petit : ferme l'ancienne sans fin observée et en ouvre une", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 2.1, batteryLevel: 81 });
    expect(decide(open({ id: 7, energyAddedKwh: 18.5, batteryEnd: 80 }), o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: null },
      { kind: "open", obs: o },
    ]);
  });

  it("nouvelle charge ailleurs avec compteur plus grand : nouvelle session (position)", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 8, batteryLevel: 60, lat: 45.75, lon: 4.85 });
    expect(decide(open({ id: 7, energyAddedKwh: 3, batteryEnd: 60 }), o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: null },
      { kind: "open", obs: o },
    ]);
  });

  it("nouvelle charge avec batterie plus basse que la fin connue : nouvelle session", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 8, batteryLevel: 40 });
    expect(decide(open({ id: 7, energyAddedKwh: 3, batteryEnd: 60 }), o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: null },
      { kind: "open", obs: o },
    ]);
  });

  it("débranchée avec un compteur remis à zéro : ferme sans fin observée", () => {
    const o = obs({ at: 9000, energyAddedKwh: 1.0 });
    expect(decide(open({ id: 7, energyAddedKwh: 18.5, batteryEnd: 80 }), o)).toEqual([
      { kind: "close", id: 7, obs: null, endObserved: false, at: null },
    ]);
  });

  it("légère dérive GPS (< 200 m) : même session", () => {
    const o = obs({ charging: true, plugged: true, energyAddedKwh: 5, batteryLevel: 58, lat: 48.8505, lon: 2.3505 });
    expect(decide(open(), o)).toEqual([{ kind: "update", id: 3, obs: o }]);
  });

  it("charge terminée, câble encore branché : ferme, fin = dernière observation en charge", () => {
    const o = obs({ at: 5000, plugged: true, complete: true, energyAddedKwh: 44.1, batteryLevel: 100 });
    expect(decide(open({ energyAddedKwh: 43.8, batteryEnd: 99 }), o)).toEqual([
      { kind: "close", id: 3, obs: o, endObserved: true, at: null },
    ]);
  });

  it("recharge qui reprend avec le même compteur (mise à jour de la voiture) : rouvre la session", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 23.4, batteryLevel: 66 });
    expect(decide(open({ id: 7, open: false, energyAddedKwh: 22.9, batteryEnd: 65 }), o)).toEqual([
      { kind: "reopen", id: 7, obs: o },
    ]);
  });

  it("session fermée, nouvelle charge avec compteur remis à zéro : nouvelle session", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 1.2, batteryLevel: 66 });
    expect(decide(open({ id: 7, open: false, energyAddedKwh: 22.9, batteryEnd: 65 }), o)).toEqual([{ kind: "open", obs: o }]);
  });

  it("session fermée, voiture branchée sans charger : rien", () => {
    const o = obs({ plugged: true, complete: true, energyAddedKwh: 22.9, batteryLevel: 65 });
    expect(decide(open({ id: 7, open: false, energyAddedKwh: 22.9, batteryEnd: 65 }), o)).toEqual([]);
  });

  it("compteur à peine plus bas (relecture après la fin) : même session", () => {
    const o = obs({ plugged: true, complete: true, energyAddedKwh: 44.0, batteryLevel: 100 });
    expect(decide(open({ energyAddedKwh: 44.06, batteryEnd: 100 }), o)).toEqual([
      { kind: "close", id: 3, obs: o, endObserved: true, at: null },
    ]);
  });

  it("préchauffage câble branché (batterie et compteur redescendent) : rouvre la même recharge", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 33.0, batteryLevel: 98 });
    expect(decide(open({ id: 6, open: false, energyAddedKwh: 33.8, batteryEnd: 99 }), o)).toEqual([
      { kind: "reopen", id: 6, obs: o },
    ]);
  });

  it("préchauffage long (plusieurs % perdus) : rouvre la même recharge", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 31.4, batteryLevel: 96 });
    expect(decide(open({ id: 6, open: false, energyAddedKwh: 34.2, batteryEnd: 100 }), o)).toEqual([
      { kind: "reopen", id: 6, obs: o },
    ]);
  });

  it("petit trajet puis nouvelle recharge (compteur remis à zéro) : nouvelle session", () => {
    const o = obs({ at: 9000, charging: true, plugged: true, energyAddedKwh: 1.2, batteryLevel: 97 });
    expect(decide(open({ id: 6, open: false, energyAddedKwh: 33.8, batteryEnd: 99 }), o)).toEqual([{ kind: "open", obs: o }]);
  });
});
