// Sobe o CRM compilado na própria máquina, com as credenciais do `.dev.vars`.
//
// Por que existe: o wrangler procura o `.dev.vars` ao lado do arquivo de
// configuração (`dist/server/`), não na raiz do projeto. Subir sem isso dá um CRM
// cego — sem Cakto, TMB, relay nem Meta — e nada avisa: a tela Integrações mostra
// tudo como "não configurada" e nenhuma venda entra. Por isso `npm start` aponta
// para cá, e o comando cru do wrangler virou `npm run start:worker`.
//
// Passar `--env-file` não resolve (o node consome a opção antes do wrangler), então
// aqui o arquivo é copiado para dentro do `dist` só enquanto o servidor roda, e
// apagado na saída. O `npm start` segue intocado, para o deploy nunca publicar
// segredo junto com o build.
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("../", import.meta.url));
const origem = path.join(raiz, ".dev.vars");
const destino = path.join(raiz, "dist", "server", ".dev.vars");

if (!existsSync(path.join(raiz, "dist", "server", "wrangler.json"))) {
  console.error("Não achei o build. Rode `npm run build` antes.");
  process.exit(1);
}

let copiado = false;
if (existsSync(origem)) { copyFileSync(origem, destino); copiado = true; }
else console.warn("Aviso: `.dev.vars` não existe. O CRM sobe sem as integrações.");

const limpar = () => { if (copiado && existsSync(destino)) rmSync(destino, { force: true }); };
process.on("exit", limpar);
for (const sinal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
  process.on(sinal, () => { limpar(); process.exit(0); });
}

const filho = spawn("npm", ["run", "start:worker", "--", ...process.argv.slice(2)], { cwd: raiz, stdio: "inherit", shell: true });
filho.on("exit", (codigo) => { limpar(); process.exit(codigo ?? 0); });
