// Manda para o Worker publicado os segredos que hoje vivem no .dev.vars.
//
// Nenhum valor passa pela linha de comando nem aparece no log: cada segredo vai
// pelo stdin do wrangler, e aqui só se imprime o nome e o tamanho.
//
//   node scripts/subir-segredos.mjs              manda todos
//   node scripts/subir-segredos.mjs CRON_TOKEN   manda só esse
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const RAIZ = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
// A config de deploy é gerada dentro de `dist` por scripts/preparar-deploy.mjs.
// Ela já morou na raiz; apontar para lá faz o wrangler morrer com ENOENT no
// meio da virada, que é o pior momento possível.
const CONFIG = "dist/server/wrangler.deploy.json";

const vars = (() => {
  const out = {};
  for (const linha of readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").split("\n")) {
    const l = linha.trim();
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
})();

const pedidos = process.argv.slice(2);
const nomes = pedidos.length ? pedidos : Object.keys(vars);

let falhas = 0;
for (const nome of nomes) {
  const valor = vars[nome];
  if (!valor) { console.log(`  pulado   ${nome} (não existe no .dev.vars)`); continue; }
  const r = spawnSync(process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "secret", "put", nome, "--config", CONFIG],
    { cwd: RAIZ, input: valor, encoding: "utf8" });
  const ok = r.status === 0;
  if (!ok) falhas++;
  console.log(`  ${ok ? "ok      " : "FALHOU  "}${nome} (${valor.length} caracteres)`);
  if (!ok) console.log((r.stderr || "").split("\n").filter(Boolean).slice(-2).map((l) => `      ${l}`).join("\n"));
}

console.log(`\n${nomes.length} segredo(s) · ${falhas ? `${falhas} falharam` : "todos no lugar"}`);
process.exit(falhas ? 1 : 0);
