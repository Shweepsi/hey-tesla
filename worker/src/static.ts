import { STATIC } from "./static.gen";

export function serveStatic(pathname: string): Response | null {
  const f = STATIC[pathname === "/" ? "/index.html" : pathname];
  if (!f) return null;
  return new Response(f.body, { headers: { "Content-Type": f.type, "Cache-Control": "no-cache" } });
}
