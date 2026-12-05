import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerPartner } from "../src/admin";
import { authCookie, json, mockFetch } from "./helpers";

const TOKEN_URL = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token";
const FLEET = "https://fleet-api.prd.eu.vn.cloud.tesla.com";

afterEach(() => vi.restoreAllMocks());

function tesla() {
  return mockFetch((url) => {
    if (url === TOKEN_URL) return json({ access_token: "ptok", expires_in: 28800 });
    if (url === `${FLEET}/api/1/partner_accounts`) return json({ response: { domain: "tesla.cancelotti.fr" } });
    return undefined;
  });
}

describe("enregistrement partenaire", () => {
  it("obtient un token partenaire puis enregistre le domaine", async () => {
    const { calls } = tesla();
    const r = await registerPartner(env);
    expect(r.ok).toBe(true);
    const tokenBody = new URLSearchParams(calls[0].body);
    expect(tokenBody.get("grant_type")).toBe("client_credentials");
    expect(tokenBody.get("client_secret")).toBe("csecret");
    expect(tokenBody.get("audience")).toBe(FLEET);
    expect(calls[1].url).toBe(`${FLEET}/api/1/partner_accounts`);
    expect(calls[1].init?.method).toBe("POST");
    expect(JSON.parse(calls[1].body!)).toEqual({ domain: "tesla.cancelotti.fr" });
    expect(new Headers(calls[1].init?.headers).get("Authorization")).toBe("Bearer ptok");
  });

  it("remonte l'échec du token partenaire", async () => {
    mockFetch((url) => (url === TOKEN_URL ? json({ error: "invalid_client" }, 401) : undefined));
    const r = await registerPartner(env);
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it("route POST /admin/register-partner derrière la garde", async () => {
    tesla();
    const ok = await SELF.fetch("https://tesla.cancelotti.fr/admin/register-partner", { method: "POST", headers: { Cookie: await authCookie() } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true });
    const denied = await SELF.fetch("https://tesla.cancelotti.fr/admin/register-partner", { method: "POST" });
    expect(denied.status).toBe(404);
  });
});
