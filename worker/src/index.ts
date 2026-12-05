import type { Env } from "./env";
import { checkAccess, validCallbackState } from "./auth";
import { handleAuth } from "./routes-auth";
import { runCollector } from "./collector/run";
import { handleApi } from "./api";
import { registerPartner } from "./admin";
import { serveStatic } from "./static";

export const notFound = () => new Response("Not found", { status: 404 });

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/.well-known/")) return serveStatic(url.pathname) ?? notFound();

    // Retour OAuth depuis auth.tesla.com : le cookie ht (SameSite=Strict) n'est pas envoyé en
    // navigation cross-site ; le state signé avec APP_KEY (posé par /auth/login, derrière la garde)
    // et recopié dans le cookie ht_state en tient lieu.
    if (url.pathname === "/auth/callback" && (await validCallbackState(req, env))) {
      return (await handleAuth(req, env, url)) ?? notFound();
    }

    const access = await checkAccess(req, env);
    if (!access.ok) return notFound();
    if (access.setCookieAndRedirect) return access.setCookieAndRedirect;

    if (url.pathname.startsWith("/auth/")) return (await handleAuth(req, env, url)) ?? notFound();
    if (url.pathname === "/admin/register-partner" && req.method === "POST") {
      return Response.json(await registerPartner(env));
    }
    if (url.pathname.startsWith("/api/")) return (await handleApi(req, env, url)) ?? notFound();

    return serveStatic(url.pathname) ?? notFound();
  },

  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runCollector(env, Date.now()).catch((e) => console.error("collecte", e)));
  },
} satisfies ExportedHandler<Env>;
