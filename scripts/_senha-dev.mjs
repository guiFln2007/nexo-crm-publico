// `hashPassword` de `lib/auth.ts`, utilizável fora do Worker.
//
// O módulo de autenticação importa `env` de `cloudflare:workers`, que só
// existe dentro do Worker — por isso ele não pode ser importado direto por um
// script de linha de comando.
//
// A saída poderia ser reimplementar o PBKDF2 aqui. Não é: duas versões da
// função de senha é ter uma que confere e outra que grava, e o dia em que
// elas divergirem é o dia em que ninguém entra. Então o que este arquivo faz
// é EMPACOTAR o módulo de verdade, com o mesmo stub que os testes usam, e
// reexportar o que o script precisa.
//
// O bundle é gerado SOB DEMANDA, em `work/`, e refeito quando `lib/auth.ts` é
// mais novo que ele: um bundle versionado envelheceria em silêncio.
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SAIDA = join("work", "_auth.bundle.mjs");

async function garantirBundle() {
  mkdirSync("work", { recursive: true });
  const fonte = statSync(join("lib", "auth.ts")).mtimeMs;
  if (existsSync(SAIDA) && statSync(SAIDA).mtimeMs >= fonte) return;
  const { build } = await import("esbuild");
  await build({
    entryPoints: [join("lib", "auth.ts")],
    bundle: true, platform: "node", format: "esm", outfile: SAIDA,
    alias: { "cloudflare:workers": "./tests/stub-workers.mjs" },
    external: ["node:*"],
    logLevel: "silent",
  });
}

await garantirBundle();
const auth = await import(new URL(`../${SAIDA.replace(/\\/g, "/")}`, import.meta.url).href);

/** O mesmo PBKDF2 do CRM, com o mesmo teto de iterações da plataforma. */
export const hashPassword = auth.hashPassword;
