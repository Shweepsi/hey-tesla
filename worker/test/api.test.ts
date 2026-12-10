import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { authCookie, insertToken, resetDb } from "./helpers";

const BASE = "https://tesla.cancelotti.fr";
const d = (day: number, h = 20) => Date.UTC(2026, 10, day, h);
const FROM = Date.UTC(2026, 10, 1);
const TO = Date.UTC(2026, 11, 1);

async function api(path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers as any), Cookie: await authCookie(), "Content-Type": "application/json" },
  });
}

async function addSession(id: number, startedAt: number, kwh: number, lat: number | null, lon: number | null, type = "ac") {
  await env.DB.prepare(
    `INSERT INTO sessions (id, vehicle_id, started_at, ended_at, last_seen_at, lat, lon, battery_start, battery_end, energy_added_kwh, charger_type)
     VALUES (?, '111', ?, ?, ?, ?, ?, 40, 60, ?, ?)`,
  ).bind(id, startedAt, startedAt + 3600_000, startedAt + 3600_000, lat, lon, kwh, type).run();
}

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("INSERT INTO places (id, name, lat, lon, radius_m) VALUES (1, 'Chez Paul', 48.85, 2.35, 150)").run();
  await env.DB.prepare("INSERT INTO place_prices (id, place_id, valid_from, price_per_kwh) VALUES (1, 1, 0, 0.25)").run();
  await addSession(1, d(3), 10, 48.8501, 2.3501);
  await addSession(2, d(10), 12, 48.8502, 2.35);
  await addSession(3, d(12), 9.4, 45.75, 4.85);
  await addSession(4, d(15), 30, 47.0, 3.0, "dc");
  await addSession(5, Date.UTC(2026, 9, 28), 50, 48.85, 2.35); // hors période
});

describe("API", () => {
  it("synthèse par lieu sur la période", async () => {
    const r = await api(`/api/summary?from=${FROM}&to=${TO}`);
    expect(r.status).toBe(200);
    const { groups } = (await r.json()) as any;
    expect(groups.map((g: any) => g.name)).toEqual(["Chez Paul", "Lieu inconnu", "Recharge rapide"]);
    expect(groups[0]).toMatchObject({ kind: "place", placeId: 1, count: 2, kwh: 22, amount: 5.5, priceMissing: false });
    expect(groups[1]).toMatchObject({ kind: "unknown", key: "u3", count: 1, kwh: 9.4, amount: null, lat: 45.75, lon: 4.85 });
    expect(groups[2]).toMatchObject({ kind: "dc", count: 1, kwh: 30, amount: null });
  });

  it("lieu sans prix : montant null et priceMissing", async () => {
    expect((await api("/api/places/1/prices/1", { method: "DELETE" })).status).toBe(204);
    const { groups } = (await (await api(`/api/summary?from=${FROM}&to=${TO}`)).json()) as any;
    expect(groups[0]).toMatchObject({ amount: null, priceMissing: true });
  });

  it("nommer un lieu inconnu le fait apparaître", async () => {
    const r = await api("/api/places", { method: "POST", body: JSON.stringify({ name: "Chez Maman", lat: 45.75, lon: 4.85, price_per_kwh: 0.2 }) });
    expect(r.status).toBe(201);
    const { groups } = (await (await api(`/api/summary?from=${FROM}&to=${TO}`)).json()) as any;
    expect(groups.find((g: any) => g.name === "Chez Maman")).toMatchObject({ kwh: 9.4, amount: 1.88 });
  });

  it("liste les recharges d'un lieu", async () => {
    const r = await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`);
    const { sessions } = (await r.json()) as any;
    expect(sessions.map((s: any) => s.id)).toEqual([2, 1]);
    expect(sessions[0]).toMatchObject({ kwh: 12, amount: 3, pricePerKwh: 0.25, priceOverride: null, batteryStart: 40, batteryEnd: 60, endObserved: true });
  });

  it("nouveau prix à partir d'une date : les recharges d'avant gardent l'ancien", async () => {
    const r = await api("/api/places/1/prices", { method: "POST", body: JSON.stringify({ price_per_kwh: 0.3, from: d(5, 0) }) });
    expect(r.status).toBe(201);
    expect(((await r.json()) as any).prices.map((p: any) => [p.valid_from, p.price_per_kwh])).toEqual([[d(5, 0), 0.3], [0, 0.25]]);
    const { sessions, prices } = (await (await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`)).json()) as any;
    expect(prices).toHaveLength(2);
    expect(sessions.map((s: any) => s.amount)).toEqual([3.6, 2.5]);
    const { groups } = (await (await api(`/api/summary?from=${FROM}&to=${TO}`)).json()) as any;
    expect(groups[0]).toMatchObject({ amount: 6.1, priceMissing: false });
  });

  it("même date : le prix est remplacé", async () => {
    await api("/api/places/1/prices", { method: "POST", body: JSON.stringify({ price_per_kwh: 0.2, from: 0 }) });
    const { prices } = (await (await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`)).json()) as any;
    expect(prices.map((p: any) => p.price_per_kwh)).toEqual([0.2]);
  });

  it("premier prix à partir d'une date : les recharges d'avant restent sans prix", async () => {
    await api("/api/places/1/prices/1", { method: "DELETE" });
    await api("/api/places/1/prices", { method: "POST", body: JSON.stringify({ price_per_kwh: 0.3, from: d(5, 0) }) });
    const { sessions } = (await (await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`)).json()) as any;
    expect(sessions.map((s: any) => s.amount)).toEqual([3.6, null]);
    const { groups } = (await (await api(`/api/summary?from=${FROM}&to=${TO}`)).json()) as any;
    expect(groups[0]).toMatchObject({ amount: null, priceMissing: true });
  });

  it("refuse un prix ou une date invalide", async () => {
    for (const body of [{ price_per_kwh: -1, from: 0 }, { price_per_kwh: "x", from: 0 }, { price_per_kwh: 0.2, from: -5 }, { price_per_kwh: 0.2 }]) {
      expect((await api("/api/places/1/prices", { method: "POST", body: JSON.stringify(body) })).status).toBe(400);
    }
    expect((await api("/api/places/9/prices", { method: "POST", body: JSON.stringify({ price_per_kwh: 0.2, from: 0 }) })).status).toBe(404);
  });

  it("prix corrigé d'une recharge, puis retour au prix du lieu", async () => {
    expect((await api("/api/sessions/2", { method: "PATCH", body: JSON.stringify({ price_per_kwh: 0.1 }) })).status).toBe(204);
    let { sessions } = (await (await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`)).json()) as any;
    expect(sessions[0]).toMatchObject({ id: 2, priceOverride: 0.1, pricePerKwh: 0.1, amount: 1.2 });
    const { groups } = (await (await api(`/api/summary?from=${FROM}&to=${TO}`)).json()) as any;
    expect(groups[0].amount).toBe(3.7);
    await api("/api/sessions/2", { method: "PATCH", body: JSON.stringify({ price_per_kwh: null }) });
    ({ sessions } = (await (await api(`/api/sessions?placeId=1&from=${FROM}&to=${TO}`)).json()) as any);
    expect(sessions[0]).toMatchObject({ priceOverride: null, amount: 3 });
  });

  it("prix corrigé : valeur invalide ou recharge inconnue", async () => {
    expect((await api("/api/sessions/2", { method: "PATCH", body: JSON.stringify({ price_per_kwh: -1 }) })).status).toBe(400);
    expect((await api("/api/sessions/2", { method: "PATCH", body: "{}" })).status).toBe(400);
    expect((await api("/api/sessions/99", { method: "PATCH", body: JSON.stringify({ price_per_kwh: 0.1 }) })).status).toBe(404);
  });

  it("liste une recharge inconnue", async () => {
    const { sessions } = (await (await api(`/api/sessions?unknown=3`)).json()) as any;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: 3, amount: null });
  });

  it("valide les lieux", async () => {
    for (const body of [{ name: "", lat: 1, lon: 1 }, { name: "x", lat: 200, lon: 1 }, { name: "x", lat: 1, lon: 1, radius_m: 5 }, { name: "x", lat: 1, lon: 1, price_per_kwh: -1 }]) {
      expect((await api("/api/places", { method: "POST", body: JSON.stringify(body) })).status).toBe(400);
    }
  });

  it("modifie puis supprime un lieu", async () => {
    const p = await api("/api/places/1", { method: "PATCH", body: JSON.stringify({ name: "Paul", radius_m: 300 }) });
    expect(await p.json()).toMatchObject({ name: "Paul", radius_m: 300 });
    expect((await api("/api/places/1", { method: "DELETE" })).status).toBe(204);
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM place_prices").first<any>()).n).toBe(0);
    expect((await api("/api/places/1", { method: "PATCH", body: "{}" })).status).toBe(404);
  });

  it("statut", async () => {
    await insertToken("a", "r", Date.now() + 3600_000, 1);
    await env.DB.prepare("INSERT INTO poller_state (id, month, api_calls, last_vehicle_state, last_error) VALUES (1, '2026-12', 42, 'asleep', 'HTTP 408')").run();
    const s = (await (await api("/api/status")).json()) as any;
    expect(s).toMatchObject({ tesla: "reauth", apiCalls: 42, month: "2026-12", lastVehicleState: "asleep", lastError: "HTTP 408" });
  });

  it("refuse /api sans cookie (404)", async () => {
    expect((await SELF.fetch(`${BASE}/api/summary?from=0&to=1`)).status).toBe(404);
  });
});
