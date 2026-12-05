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

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** State OAuth signé avec APP_KEY : impossible à fabriquer sans la clé. */
export async function signState(appKey: string): Promise<string> {
  const nonce = crypto.randomUUID();
  return `${nonce}.${await hmacHex(appKey, nonce)}`;
}

export async function verifyState(appKey: string, state: string | null): Promise<boolean> {
  if (!appKey || !state) return false;
  const [nonce, sig, ...rest] = state.split(".");
  if (!nonce || !sig || rest.length) return false;
  return safeEqual(sig, await hmacHex(appKey, nonce));
}

/** Vrai si le retour OAuth porte un state signé, identique au cookie posé par /auth/login. */
export async function validCallbackState(req: Request, env: Env): Promise<boolean> {
  const state = new URL(req.url).searchParams.get("state");
  const cookie = readCookie(req, "ht_state");
  return state !== null && cookie !== null && safeEqual(state, cookie) && verifyState(env.APP_KEY, state);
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
