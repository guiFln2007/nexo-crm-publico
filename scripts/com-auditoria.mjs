// Contas de auditoria com hora marcada para morrer.
//
// Em 24/11 duas contas de teste apareceram na lista de closers do CRM de
// produção, para a equipe ver. O motivo foi simples: o script que as criou
// falhou no meio, e a linha que as apagava ficou depois do ponto em que ele
// parou. Conta de teste que sobrevive ao teste é conta com acesso ao CRM de
// verdade.
//
// Aqui a criação e a remoção estão amarradas num `try/finally`: o que
// acontecer no meio — erro, timeout, Ctrl+C — não muda o fim. Quem for
// escrever um teste que precisa de conta usa isto, e não o
// `contas-auditoria.mjs` na mão.
//
//   import { comContasDeAuditoria } from "./com-auditoria.mjs";
//   await comContasDeAuditoria(async (vars) => { ... });
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const correr = (args) => execFileSync(process.execPath, ["scripts/contas-auditoria.mjs", ...args],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** As senhas que o criador acabou de gravar no .dev.vars. */
function lerVars() {
  const vars = {};
  for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

export async function comContasDeAuditoria(fn, { local = false } = {}) {
  const onde = local ? ["--local"] : [];
  console.log(`criando contas de auditoria (${local ? "banco local" : "PRODUÇÃO"})…`);
  correr(["--criar", ...onde]);
  let saidaLimpa = false;
  /* O Ctrl+C também passa por aqui: sem isto, interromper o teste no meio
     deixava as contas de pé. */
  const aoSair = () => {
    if (saidaLimpa) return;
    saidaLimpa = true;
    try { correr(["--apagar", ...onde]); console.log("contas de auditoria apagadas (interrompido)."); }
    catch (e) { console.log(`ATENÇÃO: não consegui apagar as contas — ${String(e).slice(0, 120)}`); }
  };
  process.once("SIGINT", () => { aoSair(); process.exit(130); });
  process.once("SIGTERM", () => { aoSair(); process.exit(143); });

  try {
    return await fn(lerVars());
  } finally {
    if (!saidaLimpa) {
      saidaLimpa = true;
      try {
        const saida = correr(["--apagar", ...onde]);
        const resumo = saida.split("\n").filter((l) => l.trim()).slice(0, 3).join(" · ");
        console.log(`contas de auditoria apagadas. ${resumo}`);
      } catch (e) {
        // Falhar aqui é grave: são contas com acesso ao CRM de verdade.
        console.log(`ATENÇÃO: NÃO consegui apagar as contas de auditoria — ${String(e).slice(0, 200)}`);
        console.log("         rode à mão: node scripts/contas-auditoria.mjs --apagar");
        process.exitCode = 1;
      }
    }
  }
}
