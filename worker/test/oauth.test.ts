import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorizeUrl, exchangeCode, getAccessToken } from "../src/tesla/oauth";
import { signState } from "../src/auth";
import { authCookie, insertToken, json, mockFetch, resetDb } from "./helpers";

const TOKEN_URL = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token";
const now = Date.UTC(2026, 11, 5, 12, 0);

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

const tokenRow = () => env.DB.prepare("SELECT * FROM tokens WHERE id = 1").first<any>();

describe("OAuth Tesla", () => {
  it("construit l'URL d'autorisation avec scopes et redirect", () => {
    const u = new URL(authorizeUrl(env, "st"));
    expect(u.origin + u.pathname).toBe("https://auth.tesla.com/oauth2/v3/authorize");
    expect(u.searchParams.get("scope")).toBe("openid offline_access vehicle_device_data vehicle_location");
    expect(u.searchParams.get("redirect_uri")).toBe("https://tesla.cancelotti.fr/auth/callback");
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("state")).toBe("st");
  });

  it("échange le code et stocke les tokens", async () => {
    const { calls } = mockFetch((url) =>
      url === TOKEN_URL ? json({ access_token: "a1", refresh_token: "r1", expires_in: 28800 }) : undefined,
    );
    await exchangeCode(env, "c0de", now);
    const body = new URLSearchParams(calls[0].body);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("c0de");
    expect(body.get("client_secret")).toBe("csecret");
    expect(body.get("audience")).toBe("https://fleet-api.prd.eu.vn.cloud.tesla.com");
    const row = await tokenRow();
    expect(row).toMatchObject({ access_token: "a1", refresh_token: "r1", expires_at: now + 28800000, needs_reauth: 0 });
  });

  it("renvoie le token valide sans appel réseau", async () => {
    await insertToken("a1", "r1", now + 3600_000);
    const { calls } = mockFetch(() => undefined);
    expect(await getAccessToken(env, now)).toBe("a1");
    expect(calls).toHaveLength(0);
  });

  it("rafraîchit un token expiré et stocke le nouveau refresh token", async () => {
    await insertToken("a1", "r1", now + 60_000);
    const { calls } = mockFetch((url) =>
      url === TOKEN_URL ? json({ access_token: "a2", refresh_token: "r2", expires_in: 28800 }) : undefined,
    );
    expect(await getAccessToken(env, now)).toBe("a2");
    const body = new URLSearchParams(calls[0].body);
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("r1");
    expect(await tokenRow()).toMatchObject({ access_token: "a2", refresh_token: "r2" });
  });

  it("refresh refusé → needs_reauth, puis plus aucun appel", async () => {
    await insertToken("a1", "r1", now - 1);
    const { calls } = mockFetch((url) => (url === TOKEN_URL ? json({ error: "login_required" }, 401) : undefined));
    expect(await getAccessToken(env, now)).toBeNull();
    expect((await tokenRow()).needs_reauth).toBe(1);
    expect(await getAccessToken(env, now)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("aucun token → null sans appel", async () => {
    const { calls } = mockFetch(() => undefined);
    expect(await getAccessToken(env, now)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("/auth/login redirige vers Tesla et pose le cookie de state", async () => {
    const r = await SELF.fetch("https://tesla.cancelotti.fr/auth/login", {
      headers: { Cookie: await authCookie() },
      redirect: "manual",
    });
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.get("Location")!);
    expect(loc.host).toBe("auth.tesla.com");
    expect(r.headers.get("Set-Cookie")).toContain(`ht_state=${loc.searchParams.get("state")}`);
  });

  it("/auth/callback refuse un state différent du cookie", async () => {
    const r = await SELF.fetch("https://tesla.cancelotti.fr/auth/callback?state=x&code=c", {
      headers: { Cookie: `${await authCookie()}; ht_state=y` },
      redirect: "manual",
    });
    expect(r.status).toBe(400);
  });

  it("/auth/callback valide échange le code et revient à #connexion", async () => {
    const st = await signState("test-key");
    mockFetch((url) =>
      url === TOKEN_URL ? json({ access_token: "a1", refresh_token: "r1", expires_in: 28800 }) : undefined,
    );
    const r = await SELF.fetch(`https://tesla.cancelotti.fr/auth/callback?state=${encodeURIComponent(st)}&code=c`, {
      headers: { Cookie: `${await authCookie()}; ht_state=${st}` },
      redirect: "manual",
    });
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("/#connexion");
    expect((await tokenRow()).refresh_token).toBe("r1");
  });

  it("/auth/callback sans cookie ht ni state → 404", async () => {
    const r = await SELF.fetch("https://tesla.cancelotti.fr/auth/callback?state=s1&code=c", { redirect: "manual" });
    expect(r.status).toBe(404);
  });

  it("refresh en erreur passagère (503) : pas de needs_reauth, erreur levée", async () => {
    await insertToken("a1", "r1", now - 1);
    mockFetch((url) => (url === TOKEN_URL ? json({}, 503) : undefined));
    await expect(getAccessToken(env, now)).rejects.toThrow("503");
    expect((await tokenRow()).needs_reauth).toBe(0);
  });

  it("/auth/callback avec un state forgé (cookie = paramètre, sans signature) → 404", async () => {
    const r = await SELF.fetch("https://tesla.cancelotti.fr/auth/callback?state=x&code=c", {
      headers: { Cookie: "ht_state=x" },
      redirect: "manual",
    });
    expect(r.status).toBe(404);
  });

  it("/auth/login puis /auth/callback sans cookie ht : le state signé suffit", async () => {
    const login = await SELF.fetch("https://tesla.cancelotti.fr/auth/login", { headers: { Cookie: await authCookie() }, redirect: "manual" });
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    mockFetch((url) => (url === TOKEN_URL ? json({ access_token: "a9", refresh_token: "r9", expires_in: 28800 }) : undefined));
    const r = await SELF.fetch(`https://tesla.cancelotti.fr/auth/callback?state=${encodeURIComponent(state)}&code=c`, {
      headers: { Cookie: `ht_state=${state}` },
      redirect: "manual",
    });
    expect(r.status).toBe(302);
    expect((await tokenRow()).refresh_token).toBe("r9");
  });
});
