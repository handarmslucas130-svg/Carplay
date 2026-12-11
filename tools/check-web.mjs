// Verificação da interface web. Roda no Node 24+ (npm run check:web).
// Falha se o JavaScript tiver erro de sintaxe ou se a página não tiver
// os elementos que o app procura por id.
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const files = ["web/index.html", "web/app.js", "web/style.css"];
for (const file of files) {
  if (!existsSync(file)) {
    console.error(`faltando: ${file}`);
    process.exit(1);
  }
}

const html = readFileSync("web/index.html", "utf8");
const js = readFileSync("web/app.js", "utf8");

try {
  new vm.Script(js, { filename: "web/app.js" });
} catch (error) {
  console.error(`erro de sintaxe em web/app.js: ${error.message}`);
  process.exit(1);
}

const ids = new Set([...js.matchAll(/\$\s*\("#([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
const missing = [...ids].filter((id) => !html.includes(`id="${id}"`));

if (missing.length) {
  console.error(`ids usados no JS e ausentes no HTML: ${missing.join(", ")}`);
  process.exit(1);
}

console.log(`ok: ${files.length} arquivos, ${ids.size} ids conferidos`);
