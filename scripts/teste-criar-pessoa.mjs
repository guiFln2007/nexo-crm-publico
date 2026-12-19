// "Adicionar pessoa" dá UM id, no CRM publicado.
//
// O teste de unidade cobra a forma da rota; este cobra o resultado, contra o
// banco de verdade. É a conferência que não existia quando o defeito entrou —
// e não existia porque a pessoa com dois ids FUNCIONA: ela entra, aparece na
// equipe, recebe lead. O que não funciona é tudo o que junta as duas pontas
// por id, e isso só se descobre olhando os dois registros lado a lado.
//
// A pessoa de teste nasce com e-mail `auditoria+...@nexo.local`, que é
// barrado antes do Resend (nenhum convite sai) e que o `--apagar` das contas
// de auditoria leva embora junto, do banco E do documento.
//
//   node scripts/teste-criar-pessoa.mjs
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const EMAIL = "auditoria+idunico@nexo.local";

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const d1 = (sql) => {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
};

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  try {
    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
      await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }

    const operacao = await p.evaluate(async () => {
      const r = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
      return r.state?.projects?.[0] ?? "";
    });

    const criar = (email) => p.evaluate(async ({ email, operacao }) => {
      const r = await fetch("/api/equipe", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "criar", email, nome: "Auditoria Id Unico", papel: "Closer", operacoes: [operacao] }),
      });
      return { status: r.status, corpo: await r.json() };
    }, { email, operacao });

    const r = await criar(EMAIL);
    if (r.status !== 200 || !r.corpo?.ok) { falha(`criar respondeu ${r.status}: ${r.corpo?.error ?? ""}`); return; }
    ok(`a pessoa foi criada (id ${r.corpo.id})`);

    const conta = d1(`SELECT id, name FROM users WHERE email = '${EMAIL}'`)[0];
    const membros = await p.evaluate(async (email) => {
      const s = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
      return (s.state?.members ?? []).filter((m) => (m.email || "").toLowerCase() === email);
    }, EMAIL);

    if (!conta) falha("a conta não entrou na tabela users");
    else if (membros.length !== 1) falha(`o documento ficou com ${membros.length} cadastro(s) para o mesmo e-mail`);
    else if (membros[0].id !== conta.id) falha(`DOIS IDS: cadastro ${membros[0].id} contra conta ${conta.id}`);
    else {
      ok(`um id só nas duas pontas: ${conta.id}`);
      if (conta.id === r.corpo.id) ok("e é o id que a rota devolveu");
      else falha(`a rota devolveu ${r.corpo.id}, mas o banco guardou ${conta.id}`);
    }

    // O mesmo e-mail de novo: tem de ser recusado, e sem criar nada.
    const bis = await criar(EMAIL);
    if (bis.status === 200) falha("o mesmo e-mail entrou DUAS VEZES na equipe");
    else ok(`o mesmo e-mail é recusado na segunda vez (${bis.status}: ${bis.corpo?.error ?? ""})`);
    const quantas = Number(d1(`SELECT COUNT(*) AS n FROM users WHERE email = '${EMAIL}'`)[0].n);
    if (quantas === 1) ok("e continua existindo uma conta só");
    else falha(`há ${quantas} conta(s) com o mesmo e-mail`);
  } finally {
    await navegador.close();
  }
});

console.log(`\n${falhas.length ? `${falhas.length} FALHA(S)` : "tudo certo"}`);
process.exitCode = falhas.length ? 1 : 0;
