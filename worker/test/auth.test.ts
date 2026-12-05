import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { authCookie, sha256Hex } from "./helpers";

const BASE = "https://tesla.cancelotti.fr";

describe("garde par clé", () => {
  it("refuse sans cookie (404)", async () => {
    const r = await SELF.fetch(`${BASE}/`, { redirect: "manual" });
    expect(r.status).toBe(404);
  });

  it("refuse une mauvaise clé (404)", async () => {
    const r = await SELF.fetch(`${BASE}/?key=wrong`, { redirect: "manual" });
    expect(r.status).toBe(404);
  });

  it("accepte la bonne clé, pose le cookie et redirige vers /", async () => {
    const r = await SELF.fetch(`${BASE}/?key=test-key`, { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("/");
    const c = r.headers.get("Set-Cookie") ?? "";
    expect(c).toContain(`ht=${await sha256Hex("test-key")}`);
    expect(c).toContain("HttpOnly");
    expect(c).toContain("Secure");
    expect(c).toContain("SameSite=Strict");
  });

  it("laisse passer avec le cookie valide", async () => {
    const r = await SELF.fetch(`${BASE}/`, { headers: { Cookie: await authCookie() } });
    expect(r.status).toBe(200);
  });

  it("sert la clé publique Tesla sans authentification", async () => {
    const r = await SELF.fetch(`${BASE}/.well-known/appspecific/com.tesla.3p.public-key.pem`);
    expect(r.status).toBe(200);
    expect(await r.text()).toMatch(/^-----BEGIN PUBLIC KEY-----/);
  });
});
