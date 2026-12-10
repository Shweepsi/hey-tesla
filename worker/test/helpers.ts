export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function authCookie(): Promise<string> {
  return `ht=${await sha256Hex("test-key")}`;
}

import { env } from "cloudflare:test";
import { vi } from "vitest";

export async function resetDb(): Promise<void> {
  await env.DB.batch(
    ["tokens", "poller_state", "place_prices", "places", "sessions"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
}

export type Route = (url: string, init: RequestInit | undefined) => Response | undefined;

/** Remplace fetch global ; chaque appel est enregistré. Une requête non prévue fait échouer. */
export function mockFetch(route: Route) {
  const calls: { url: string; init?: RequestInit; body?: string }[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const body = init?.body !== undefined ? String(init.body) : undefined;
    calls.push({ url, init, body });
    const r = route(url, init);
    if (!r) throw new Error(`Requête inattendue: ${url}`);
    return r;
  });
  return { calls, spy };
}

export const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

export async function insertToken(access: string, refresh: string, expiresAt: number, needsReauth = 0) {
  await env.DB.prepare(
    "INSERT OR REPLACE INTO tokens (id, access_token, refresh_token, expires_at, needs_reauth) VALUES (1, ?, ?, ?, ?)",
  ).bind(access, refresh, expiresAt, needsReauth).run();
}
