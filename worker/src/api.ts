import type { Env } from "./env";
import { amount, matchPlace, type Place } from "./places";

interface SessionRow {
  id: number; started_at: number; ended_at: number | null; lat: number | null; lon: number | null;
  battery_start: number | null; battery_end: number | null; energy_added_kwh: number;
  charger_type: "ac" | "dc"; end_observed: number;
}

export interface Group {
  key: string; kind: "place" | "unknown" | "dc"; placeId: number | null; name: string;
  count: number; kwh: number; amount: number | null; priceMissing: boolean;
  lat?: number | null; lon?: number | null; sessionId?: number;
}

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const bad = (error: string) => json({ error }, 400);
const round1 = (n: number) => Math.round(n * 1000) / 1000;

async function allPlaces(env: Env): Promise<Place[]> {
  return (await env.DB.prepare("SELECT * FROM places ORDER BY id").all<Place>()).results;
}

async function sessionsBetween(env: Env, from: number, to: number): Promise<SessionRow[]> {
  return (await env.DB.prepare("SELECT * FROM sessions WHERE started_at >= ? AND started_at < ? ORDER BY started_at DESC")
    .bind(from, to).all<SessionRow>()).results;
}

function parseRange(url: URL): { from: number; to: number } | null {
  const from = Number(url.searchParams.get("from"));
  const to = Number(url.searchParams.get("to"));
  if (!url.searchParams.has("from") || !url.searchParams.has("to") || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  return { from, to };
}

export async function summary(env: Env, from: number, to: number): Promise<Group[]> {
  const places = await allPlaces(env);
  const groups = new Map<string, Group>();
  const priceKwh = new Map<string, number>();
  for (const s of await sessionsBetween(env, from, to)) {
    let g: Group;
    if (s.charger_type === "dc") {
      g = groups.get("dc") ?? { key: "dc", kind: "dc", placeId: null, name: "Recharge rapide", count: 0, kwh: 0, amount: null, priceMissing: false };
    } else {
      const p = matchPlace(s.lat, s.lon, places);
      if (p) {
        const key = `p${p.id}`;
        g = groups.get(key) ?? { key, kind: "place", placeId: p.id, name: p.name, count: 0, kwh: 0, amount: null, priceMissing: p.price_per_kwh === null };
        if (p.price_per_kwh !== null) priceKwh.set(key, p.price_per_kwh);
      } else {
        g = { key: `u${s.id}`, kind: "unknown", placeId: null, name: "Lieu inconnu", count: 0, kwh: 0, amount: null, priceMissing: false, lat: s.lat, lon: s.lon, sessionId: s.id };
      }
    }
    g.count++;
    g.kwh = round1(g.kwh + s.energy_added_kwh);
    groups.set(g.key, g);
  }
  for (const [key, price] of priceKwh) {
    const g = groups.get(key)!;
    g.amount = amount(g.kwh, price);
  }
  return [...groups.values()].sort((a, b) => (a.kind === "dc" ? 1 : 0) - (b.kind === "dc" ? 1 : 0) || b.kwh - a.kwh);
}

function sessionView(s: SessionRow, price: number | null) {
  return {
    id: s.id, startedAt: s.started_at, endedAt: s.ended_at, kwh: s.energy_added_kwh,
    batteryStart: s.battery_start, batteryEnd: s.battery_end, endObserved: s.end_observed === 1,
    amount: amount(s.energy_added_kwh, price),
  };
}

type PlaceInput = { name?: unknown; lat?: unknown; lon?: unknown; radius_m?: unknown; price_per_kwh?: unknown };

function validate(b: PlaceInput, partial: boolean): string | null {
  const has = (k: keyof PlaceInput) => b[k] !== undefined;
  if ((!partial || has("name")) && (typeof b.name !== "string" || !b.name.trim())) return "Nom obligatoire";
  if ((!partial || has("lat")) && (typeof b.lat !== "number" || b.lat < -90 || b.lat > 90)) return "Latitude invalide";
  if ((!partial || has("lon")) && (typeof b.lon !== "number" || b.lon < -180 || b.lon > 180)) return "Longitude invalide";
  if (has("radius_m") && (typeof b.radius_m !== "number" || b.radius_m < 20 || b.radius_m > 5000)) return "Rayon entre 20 et 5000 m";
  if (has("price_per_kwh") && b.price_per_kwh !== null && (typeof b.price_per_kwh !== "number" || b.price_per_kwh < 0)) return "Prix invalide";
  return null;
}

async function readBody(req: Request): Promise<PlaceInput | null> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as PlaceInput) : null;
  } catch {
    return null;
  }
}

export async function handleApi(req: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;

  if (path === "/api/summary" && req.method === "GET") {
    const range = parseRange(url);
    if (!range) return bad("Période invalide");
    return json({ groups: await summary(env, range.from, range.to) });
  }

  if (path === "/api/sessions" && req.method === "GET") {
    const unknown = url.searchParams.get("unknown");
    if (unknown !== null) {
      const s = await env.DB.prepare("SELECT * FROM sessions WHERE id = ?").bind(Number(unknown)).first<SessionRow>();
      return json({ sessions: s ? [sessionView(s, null)] : [] });
    }
    const range = parseRange(url);
    const placeId = Number(url.searchParams.get("placeId"));
    if (!range || !placeId) return bad("Paramètres invalides");
    const places = await allPlaces(env);
    const place = places.find((p) => p.id === placeId);
    if (!place) return json({ error: "Lieu introuvable" }, 404);
    const list = (await sessionsBetween(env, range.from, range.to))
      .filter((s) => s.charger_type === "ac" && matchPlace(s.lat, s.lon, places)?.id === placeId)
      .map((s) => sessionView(s, place.price_per_kwh));
    return json({ place, sessions: list });
  }

  if (path === "/api/places" && req.method === "GET") return json({ places: await allPlaces(env) });

  if (path === "/api/places" && req.method === "POST") {
    const b = await readBody(req);
    if (!b) return bad("JSON invalide");
    const err = validate(b, false);
    if (err) return bad(err);
    const p = await env.DB.prepare(
      "INSERT INTO places (name, lat, lon, radius_m, price_per_kwh) VALUES (?, ?, ?, ?, ?) RETURNING *",
    ).bind((b.name as string).trim(), b.lat, b.lon, (b.radius_m as number) ?? 150, (b.price_per_kwh as number | null) ?? null).first<Place>();
    return json(p, 201);
  }

  const m = path.match(/^\/api\/places\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    const existing = await env.DB.prepare("SELECT * FROM places WHERE id = ?").bind(id).first<Place>();
    if (!existing) return json({ error: "Lieu introuvable" }, 404);
    if (req.method === "DELETE") {
      await env.DB.prepare("DELETE FROM places WHERE id = ?").bind(id).run();
      return new Response(null, { status: 204 });
    }
    if (req.method === "PATCH") {
      const b = await readBody(req);
      if (!b) return bad("JSON invalide");
      const err = validate(b, true);
      if (err) return bad(err);
      const next: Place = {
        ...existing,
        ...(b.name !== undefined && { name: (b.name as string).trim() }),
        ...(b.radius_m !== undefined && { radius_m: b.radius_m as number }),
        ...(b.price_per_kwh !== undefined && { price_per_kwh: b.price_per_kwh as number | null }),
        ...(b.lat !== undefined && { lat: b.lat as number }),
        ...(b.lon !== undefined && { lon: b.lon as number }),
      };
      await env.DB.prepare("UPDATE places SET name = ?, lat = ?, lon = ?, radius_m = ?, price_per_kwh = ? WHERE id = ?")
        .bind(next.name, next.lat, next.lon, next.radius_m, next.price_per_kwh, id).run();
      return json(next);
    }
  }

  if (path === "/api/status" && req.method === "GET") {
    const t = await env.DB.prepare("SELECT refresh_token, needs_reauth FROM tokens WHERE id = 1")
      .first<{ refresh_token: string | null; needs_reauth: number }>();
    const p = await env.DB.prepare("SELECT * FROM poller_state WHERE id = 1").first<any>();
    return json({
      tesla: !t?.refresh_token ? "none" : t.needs_reauth ? "reauth" : "connected",
      apiCalls: p?.api_calls ?? 0,
      month: p?.month ?? null,
      lastVehicleState: p?.last_vehicle_state ?? null,
      lastError: p?.last_error ?? null,
      lastDataReadAt: p?.last_data_read_at ?? null,
    });
  }

  return null;
}
