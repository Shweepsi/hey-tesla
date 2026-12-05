import type { Env } from "./env";
import { DOMAIN, FLEET_BASE, TOKEN_URL } from "./tesla/config";

export async function registerPartner(env: Env): Promise<{ ok: boolean; status: number; body: unknown }> {
  const t = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env.TESLA_CLIENT_ID,
      client_secret: env.TESLA_CLIENT_SECRET,
      scope: "openid vehicle_device_data vehicle_location",
      audience: FLEET_BASE,
    }).toString(),
  });
  const tBody = await t.json().catch(() => null);
  if (!t.ok) return { ok: false, status: t.status, body: tBody };

  const r = await fetch(`${FLEET_BASE}/api/1/partner_accounts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${(tBody as { access_token: string }).access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ domain: DOMAIN }),
  });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => null) };
}
