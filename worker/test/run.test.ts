import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCollector } from "../src/collector/run";
import { insertToken, json, mockFetch, resetDb } from "./helpers";

const FLEET = "https://fleet-api.prd.eu.vn.cloud.tesla.com";
const t0 = Date.UTC(2026, 11, 5, 20, 0);
const TICK = 15 * 60_000;

type Car = { state: string; data?: { status?: number; charging_state?: string; kwh?: number; battery?: number; noCharge?: boolean } };

function car(c: Car) {
  return mockFetch((url) => {
    if (url === `${FLEET}/api/1/vehicles`) return json({ response: [{ id: 1, id_s: "111", state: c.state }] });
    if (url.startsWith(`${FLEET}/api/1/vehicles/111/vehicle_data`)) {
      const d = c.data ?? {};
      if (d.status && d.status !== 200) return json({ error: "vehicle unavailable" }, d.status);
      if (d.noCharge) return json({ response: { drive_state: { latitude: 48.85, longitude: 2.35 } } });
      return json({
        response: {
          charge_state: {
            charging_state: d.charging_state ?? "Disconnected",
            charge_energy_added: d.kwh ?? 0,
            battery_level: d.battery ?? 50,
            fast_charger_present: false,
          },
          drive_state: { latitude: 48.85, longitude: 2.35 },
        },
      });
    }
    return undefined;
  });
}

const sessions = async () => (await env.DB.prepare("SELECT * FROM sessions ORDER BY id").all<any>()).results;
const poller = () => env.DB.prepare("SELECT * FROM poller_state WHERE id = 1").first<any>();

beforeEach(async () => {
  await resetDb();
  await insertToken("tok", "ref", t0 + 8 * 3600_000);
});
afterEach(() => vi.restoreAllMocks());

describe("runCollector", () => {
  it("voiture endormie : un seul appel, aucune lecture", async () => {
    const { calls } = car({ state: "asleep" });
    await runCollector(env, t0);
    expect(calls.map((c) => c.url)).toEqual([`${FLEET}/api/1/vehicles`]);
    expect(await sessions()).toHaveLength(0);
    expect((await poller()).api_calls).toBe(1);
  });

  it("ne réveille jamais la voiture", async () => {
    const { calls } = car({ state: "asleep" });
    await runCollector(env, t0);
    expect(calls.some((c) => c.url.includes("wake_up"))).toBe(false);
  });

  it("suit une session de bout en bout", async () => {
    car({ state: "online", data: { charging_state: "Charging", kwh: 3.2, battery: 40 } });
    await runCollector(env, t0);
    let s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ charger_type: "ac", energy_added_kwh: 3.2, battery_start: 40, started_at: t0, lat: 48.85, lon: 2.35, ended_at: null });
    expect((await poller()).api_calls).toBe(2);
    expect(calls0Auth()).toBe(true);

    vi.restoreAllMocks();
    car({ state: "online", data: { charging_state: "Charging", kwh: 7.9, battery: 48 } });
    await runCollector(env, t0 + TICK);
    s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ energy_added_kwh: 7.9, battery_end: 48, last_seen_at: t0 + TICK });

    vi.restoreAllMocks();
    car({ state: "online", data: { charging_state: "Complete", kwh: 9.4, battery: 52 } });
    await runCollector(env, t0 + 2 * TICK);
    s = await sessions();
    expect(s[0]).toMatchObject({ energy_added_kwh: 9.4, battery_end: 52, ended_at: t0 + TICK, end_observed: 1 });

    vi.restoreAllMocks();
    car({ state: "online", data: { charging_state: "Disconnected", kwh: 9.4, battery: 52 } });
    await runCollector(env, t0 + 3 * TICK);
    s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ energy_added_kwh: 9.4, ended_at: t0 + TICK, end_observed: 1 });
  });

  it("pause puis reprise : une seule session, kWh non doublés", async () => {
    const steps: [string, number, number][] = [["Charging", 15, 60], ["Stopped", 15, 70], ["Charging", 18, 74], ["Charging", 20, 76], ["Disconnected", 20, 76]];
    for (const [i, [cs, kwh, battery]] of steps.entries()) {
      vi.restoreAllMocks();
      car({ state: "online", data: { charging_state: cs, kwh, battery } });
      await runCollector(env, t0 + i * TICK);
    }
    const s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ energy_added_kwh: 20, ended_at: t0 + 3 * TICK, end_observed: 1 });
  });

  it("recharge coupée par une mise à jour puis reprise : une seule session, kWh non doublés", async () => {
    const steps: [string, number, number][] = [
      ["Charging", 1.5, 35], ["Charging", 22.9, 65], ["Disconnected", 22.9, 65],
      ["Charging", 23.6, 66], ["Charging", 43.8, 99], ["Complete", 44.1, 100],
    ];
    for (const [i, [cs, kwh, battery]] of steps.entries()) {
      vi.restoreAllMocks();
      car({ state: "online", data: { charging_state: cs, kwh, battery } });
      await runCollector(env, t0 + i * TICK);
    }
    const s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({
      started_at: t0, battery_start: 35, battery_end: 100, energy_added_kwh: 44.1, ended_at: t0 + 4 * TICK, end_observed: 1,
    });
  });

  it("charge terminée, compteur relu un peu plus bas : aucune session fantôme", async () => {
    const steps: [string, number, number][] = [
      ["Charging", 43.8, 99], ["Charging", 44.06, 100], ["Complete", 44.0, 100], ["Complete", 43.98, 100], ["Complete", 44.0, 100],
    ];
    for (const [i, [cs, kwh, battery]] of steps.entries()) {
      vi.restoreAllMocks();
      car({ state: "online", data: { charging_state: cs, kwh, battery } });
      await runCollector(env, t0 + i * TICK);
    }
    const s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ energy_added_kwh: 44.06, battery_end: 100, ended_at: t0 + TICK, end_observed: 1 });
  });

  it("préchauffage après la fin puis complément de charge : une seule session, kWh non doublés", async () => {
    const steps: [string, number, number][] = [
      ["Charging", 1.1, 43], ["Charging", 33.8, 99], ["Complete", 33.8, 99],
      ["Charging", 33.0, 98], ["Charging", 32.2, 97], ["Charging", 34.2, 100], ["Complete", 34.26, 100],
    ];
    for (const [i, [cs, kwh, battery]] of steps.entries()) {
      vi.restoreAllMocks();
      car({ state: "online", data: { charging_state: cs, kwh, battery } });
      // Lectures au repos espacées d'au moins 30 min.
      await runCollector(env, t0 + i * 2 * TICK);
    }
    const s = await sessions();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({
      started_at: t0, battery_start: 43, battery_end: 100, energy_added_kwh: 34.26, ended_at: t0 + 10 * TICK, end_observed: 1,
    });
  });

  it("réponse sans état de charge : session inchangée, erreur notée", async () => {
    await env.DB.prepare(
      "INSERT INTO sessions (id, vehicle_id, started_at, last_seen_at, battery_end, energy_added_kwh, charger_type) VALUES (5, '111', ?, ?, 65, 22.9, 'ac')",
    ).bind(t0 - TICK, t0 - TICK).run();
    car({ state: "online", data: { noCharge: true } });
    await runCollector(env, t0);
    expect((await sessions())[0]).toMatchObject({ energy_added_kwh: 22.9, battery_end: 65, ended_at: null });
    expect((await poller()).last_error).toBe("Données de charge absentes");
  });

  it("erreur 408 sur vehicle_data : session inchangée, erreur notée, appel compté", async () => {
    await env.DB.prepare(
      "INSERT INTO sessions (id, vehicle_id, started_at, last_seen_at, energy_added_kwh, charger_type) VALUES (5, '111', ?, ?, 4.0, 'ac')",
    ).bind(t0 - TICK, t0 - TICK).run();
    car({ state: "online", data: { status: 408 } });
    await runCollector(env, t0);
    const s = await sessions();
    expect(s[0]).toMatchObject({ energy_added_kwh: 4.0, ended_at: null, last_seen_at: t0 - TICK });
    const p = await poller();
    expect(p.last_error).toBe("HTTP 408");
    expect(p.api_calls).toBe(2);
  });

  it("erreur 429 sur la liste : pas d'exception, erreur notée", async () => {
    mockFetch((url) => (url === `${FLEET}/api/1/vehicles` ? json({}, 429) : undefined));
    await expect(runCollector(env, t0)).resolves.toBeUndefined();
    expect((await poller()).last_error).toBe("HTTP 429");
  });

  it("budget épuisé : aucune requête", async () => {
    await env.DB.prepare("INSERT INTO poller_state (id, month, api_calls) VALUES (1, '2026-12', 4750)").run();
    const { calls } = car({ state: "online" });
    await runCollector(env, t0);
    expect(calls).toHaveLength(0);
  });

  it("token Tesla indisponible (503) : erreur notée, collecte reprendra", async () => {
    await insertToken("tok", "ref", t0 - 1);
    mockFetch((url) => (url.includes("/oauth2/v3/token") ? json({}, 503) : undefined));
    await runCollector(env, t0);
    expect((await poller()).last_error).toContain("503");
    expect((await env.DB.prepare("SELECT needs_reauth FROM tokens").first<any>()).needs_reauth).toBe(0);
  });

  it("reconnexion nécessaire : aucune requête", async () => {
    await insertToken("tok", "ref", t0 + 3600_000, 1);
    const { calls } = car({ state: "online" });
    await runCollector(env, t0);
    expect(calls).toHaveLength(0);
  });
});

function calls0Auth(): boolean {
  const f = (globalThis.fetch as any).mock.calls[0];
  return new Headers(f[1]?.headers).get("Authorization") === "Bearer tok";
}
