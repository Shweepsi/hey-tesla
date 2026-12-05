import type { Env } from "../env";
import { AUTHORIZE_URL, FLEET_BASE, REDIRECT_URI, SCOPES, TOKEN_URL } from "./config";

const REFRESH_MARGIN_MS = 5 * 60_000;

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

export function authorizeUrl(env: Env, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", env.TESLA_CLIENT_ID);
  u.searchParams.set("redirect_uri", REDIRECT_URI);
  u.searchParams.set("scope", SCOPES);
  u.searchParams.set("state", state);
  u.searchParams.set("prompt_missing_scopes", "true");
  return u.toString();
}

async function postToken(params: Record<string, string>): Promise<Response> {
  return fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
}

async function saveTokens(env: Env, t: TokenResponse, now: number, fallbackRefresh: string | null) {
  await env.DB.prepare(
    `INSERT INTO tokens (id, access_token, refresh_token, expires_at, needs_reauth) VALUES (1, ?, ?, ?, 0)
     ON CONFLICT(id) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token,
       expires_at = excluded.expires_at, needs_reauth = 0`,
  ).bind(t.access_token, t.refresh_token ?? fallbackRefresh, now + t.expires_in * 1000).run();
}

export async function exchangeCode(env: Env, code: string, now: number): Promise<void> {
  const r = await postToken({
    grant_type: "authorization_code",
    client_id: env.TESLA_CLIENT_ID,
    client_secret: env.TESLA_CLIENT_SECRET,
    code,
    audience: FLEET_BASE,
    redirect_uri: REDIRECT_URI,
  });
  if (!r.ok) throw new Error(`Échange du code refusé (HTTP ${r.status})`);
  await saveTokens(env, (await r.json()) as TokenResponse, now, null);
}

export async function getAccessToken(env: Env, now: number): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT access_token, refresh_token, expires_at, needs_reauth FROM tokens WHERE id = 1",
  ).first<{ access_token: string | null; refresh_token: string | null; expires_at: number | null; needs_reauth: number }>();
  if (!row || row.needs_reauth === 1 || !row.refresh_token) return null;
  if (row.access_token && row.expires_at !== null && row.expires_at - now > REFRESH_MARGIN_MS) return row.access_token;

  const r = await postToken({
    grant_type: "refresh_token",
    client_id: env.TESLA_CLIENT_ID,
    refresh_token: row.refresh_token,
  });
  if (r.status === 400 || r.status === 401) {
    // invalid_grant : refresh token révoqué ou expiré → reconnexion manuelle.
    await env.DB.prepare("UPDATE tokens SET needs_reauth = 1 WHERE id = 1").run();
    return null;
  }
  if (!r.ok) throw new Error(`Token Tesla : HTTP ${r.status}`);
  const t = (await r.json()) as TokenResponse;
  await saveTokens(env, t, now, row.refresh_token);
  return t.access_token;
}
