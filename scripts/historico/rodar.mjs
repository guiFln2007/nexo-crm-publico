// Monta e roda o puxador de histórico na máquina.
//
// O bundle existe porque os clientes das plataformas importam `env` de
// `cloudflare:workers`, que só existe no Worker. O stub dos testes espelha o
// `process.env`, então os segredos do `.dev.vars` chegam intactos sem copiar
// nada para lugar nenhum.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";

const saida = process.argv[2];
if (!saida) throw new Error("uso: node scripts/historico/rodar.mjs <arquivo.json>");

// `.dev.vars` tem as credenciais das plataformas. Entram no ambiente do
// processo filho e não são escritas em nenhum arquivo.
const env = { ...process.env };
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

mkdirSync(".sites-runtime/historico", { recursive: true });
await build({
  entryPoints: ["scripts/historico/puxar.ts"],
  bundle: true, platform: "node", format: "esm",
  outdir: ".sites-runtime/historico", outExtension: { ".js": ".mjs" },
  alias: { "cloudflare:workers": "./tests/stub-workers.mjs" },
});
execFileSync(process.execPath, [".sites-runtime/historico/puxar.mjs", saida], { stdio: "inherit", env });
