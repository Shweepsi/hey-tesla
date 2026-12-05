import type { Env } from "./env";
import { signState, validCallbackState } from "./auth";
import { authorizeUrl, exchangeCode } from "./tesla/oauth";

export async function handleAuth(req: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname === "/auth/login") {
    const state = await signState(env.APP_KEY);
    return new Response(null, {
      status: 302,
      headers: {
        Location: authorizeUrl(env, state),
        "Set-Cookie": `ht_state=${state}; HttpOnly; Secure; SameSite=Lax; Max-Age=600; Path=/auth`,
      },
    });
  }
  if (url.pathname === "/auth/callback") {
    const code = url.searchParams.get("code");
    if (!code || !(await validCallbackState(req, env))) {
      return new Response("State invalide", { status: 400 });
    }
    try {
      await exchangeCode(env, code, Date.now());
    } catch (e) {
      return new Response(String(e instanceof Error ? e.message : e), { status: 502 });
    }
    return new Response(null, {
      status: 302,
      headers: { Location: "/#connexion", "Set-Cookie": "ht_state=; Max-Age=0; Path=/auth" },
    });
  }
  return null;
}
