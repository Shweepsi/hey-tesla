import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { authCookie } from "./helpers";

const get = async (path: string) => SELF.fetch(`https://tesla.cancelotti.fr${path}`, { headers: { Cookie: await authCookie() } });

describe("interface : design system HeyWatchlist", () => {
  it("sert les jetons sombres et clairs", async () => {
    const r = await get("/tokens.css");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/css");
    const css = await r.text();
    expect(css).toContain("--primary: #4f9cf7");
    expect(css).toContain("@media (prefers-color-scheme: light)");
    expect(css).toContain("--primary: #1a66cc");
  });

  it("la page charge les jetons avant les styles et suit le thème du téléphone", async () => {
    const html = await (await get("/")).text();
    const t = html.indexOf('<link rel="stylesheet" href="/tokens.css">');
    expect(t).toBeGreaterThan(-1);
    expect(t).toBeLessThan(html.indexOf('href="/style.css"'));
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).not.toContain('theme-color" content="#111418"');
  });

  it("les styles n'ont plus les anciennes couleurs codées en dur", async () => {
    const css = await (await get("/style.css")).text();
    for (const c of ["#111418", "#1b2027", "#3e8bff"]) expect(css).not.toContain(c);
  });
});

describe("interface : icônes et écrans", () => {
  it("sert les icônes HeyWatchlist", async () => {
    const r = await get("/icons.js");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toContain("text/javascript");
    const js = await r.text();
    expect(js).toContain("export function icon");
    expect(js).toContain('stroke-width="1.75"');
  });

  it("l'app utilise les icônes, sans alert ni confirm", async () => {
    const js = await (await get("/app.js")).text();
    expect(js).toContain('import { icon } from "/icons.js"');
    expect(js).not.toContain("alert(");
    expect(js).not.toContain("confirm(");
  });

  it("la page n'a plus le symbole ⚙︎", async () => {
    expect(await (await get("/")).text()).not.toContain("⚙︎");
  });
});
