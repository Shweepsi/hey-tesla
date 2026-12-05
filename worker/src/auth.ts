import type { Env } from "./env";

const COOKIE = "ht";
const MAX_AGE = 31536000;

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function cookieValue(appKey: string): Promise<string> {
  return sha256Hex(appKey);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export type Access = { ok: true; setCookieAndRedirect?: Response } | { ok: false };

export async function checkAccess(req: Request, env: Env): Promise<Access> {
  if (!env.APP_KEY) return { ok: false };
  const expected = await cookieValue(env.APP_KEY);
  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  if (key !== null) {
    if (!safeEqual(await sha256Hex(key), expected)) return { ok: false };
    url.searchParams.delete("key");
    const location = url.pathname + (url.search || "");
    return {
      ok: true,
      setCookieAndRedirect: new Response(null, {
        status: 302,
        headers: {
          Location: location,
          "Set-Cookie": `${COOKIE}=${expected}; HttpOnly; Secure; SameSite=Strict; Max-Age=${MAX_AGE}; Path=/`,
        },
      }),
    };
  }
  const c = readCookie(req, COOKIE);
  if (c !== null && safeEqual(c, expected)) return { ok: true };
  return { ok: false };
}
