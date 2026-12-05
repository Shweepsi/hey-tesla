// Intègre worker/public/** dans src/static.gen.ts (pas d'upload d'assets séparé au déploiement).
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath : `.pathname` donne « /C:/… » sous Windows, que fs lit comme « C:\C:\… ».
const root = fileURLToPath(new URL("../public/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".pem": "application/x-pem-file" };
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files["/" + relative(root, p).replaceAll("\\", "/")] = { type: types[extname(p)] ?? "application/octet-stream", body: readFileSync(p, "utf8") };
  }
};
walk(root);
writeFileSync(new URL("../src/static.gen.ts", import.meta.url), `// Généré par scripts/embed.mjs — ne pas modifier.\nexport const STATIC: Record<string, { type: string; body: string }> = ${JSON.stringify(files, null, 1)};\n`);
console.log(`static.gen.ts : ${Object.keys(files).length} fichiers`);
