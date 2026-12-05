import type { Env } from "./env";
import { checkAccess } from "./auth";

export const notFound = () => new Response("Not found", { status: 404 });

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/.well-known/")) return env.ASSETS.fetch(req);

    const access = await checkAccess(req, env);
    if (!access.ok) return notFound();
    if (access.setCookieAndRedirect) return access.setCookieAndRedirect;

    return env.ASSETS.fetch(req);
  },

  async scheduled(_c: ScheduledController, _env: Env, _ctx: ExecutionContext): Promise<void> {},
} satisfies ExportedHandler<Env>;
