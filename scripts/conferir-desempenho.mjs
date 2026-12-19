// Abre o painel de Desempenho num navegador de verdade e conta o que viu.
//
// Existe porque `curl 200` e `tsc --noEmit` não provam que a tela funciona:
// um `ReferenceError` numa função de render derruba a árvore do React e o
// servidor continua respondendo 200 com a casca da página. Aqui o teste é o
// que a pessoa faz: entrar, abrir a tela, e olhar se tem número e se o console
// ficou limpo.
//
//   node scripts/conferir-desempenho.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LARGURA = Number(arg("largura", "1280"));

const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const navegador = await chromium.launch();
const ctx = await navegador.newContext(
  LARGURA < 600
    ? { ...devices["Pixel 7"], ignoreHTTPSErrors: BASE.includes("127.0.0.1") }
    : { viewport: { width: LARGURA, height: 900 }, locale: "pt-BR", ignoreHTTPSErrors: BASE.includes("127.0.0.1") },
);
const p = await ctx.newPage();

const problemas = [];
p.on("pageerror", (e) => problemas.push("erro de JS: " + String(e.message).slice(0, 200)));
p.on("console", (m) => { if (m.type() === "error") problemas.push("console: " + m.text().slice(0, 160)); });
p.on("response", (r) => {
  if (r.url().includes("/api/desempenho")) console.log("  /api/desempenho respondeu " + r.status());
});

await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await p.waitForSelector(".boot input, .app", { timeout: 30000 });
if (!(await p.locator(".app").count())) {
  const campos = p.locator(".boot input");
  await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
  await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);
  await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
  await p.waitForSelector(".app", { timeout: 30000 });
}

await p.evaluate("window.location.hash = 'experiments'");
await p.waitForTimeout(1200);
await p.waitForFunction("!/somando o per/i.test(document.body.innerText)", null, { timeout: 15000 }).catch(() => null);
await p.waitForTimeout(600);

const abas = await p.locator(".tabs button").allTextContents();
const temTabelaCloser = await p.getByRole("heading", { name: "Closers" }).count();
const temTabelaSdr = await p.getByRole("heading", { name: "SDRs" }).count();
const linhas = await p.locator(".desemp-tabela tbody tr").count();
const numerosClicaveis = await p.locator(".desemp-numero").count();
const barras = await p.locator(".desemp-barra").count();

console.log("abas:", abas.join(" | "));
console.log("tabela de closers:", temTabelaCloser ? "sim" : "NAO");
console.log("tabela de SDRs:", temTabelaSdr ? "sim" : "NAO");
console.log("linhas de pessoa:", linhas);
console.log("numeros clicaveis:", numerosClicaveis);
console.log("barras do grafico:", barras);

// O detalhe: clicar num número tem de abrir a lista daquele número.
if (numerosClicaveis) {
  await p.locator(".desemp-numero").first().click();
  await p.waitForTimeout(500);
  const detalhe = await p.locator(".desemp-detalhe").count();
  console.log("detalhe abriu:", detalhe ? "sim" : "NAO");
  await p.getByRole("button", { name: /voltar/i }).first().click().catch(() => null);
  await p.waitForTimeout(300);
}

// E clicar no NOME abre todas as contas da pessoa de uma vez.
const nomes = await p.locator(".desemp-pessoa").count();
if (nomes) {
  await p.locator(".desemp-pessoa").first().click();
  await p.waitForTimeout(500);
  const secoes = await p.locator(".desemp-secao").count();
  console.log("detalhe da pessoa:", secoes ? secoes + " secao(oes)" : "NAO abriu");
  await p.getByRole("button", { name: /voltar/i }).first().click().catch(() => null);
  await p.waitForTimeout(300);
}

// O print e da aba que interessa, e ele vem ANTES de trocar de aba.
await p.screenshot({ path: "auditoria-celular/painel-desempenho.png", fullPage: true });

// E a aba de Experimentos tem de continuar funcionando.
await p.getByRole("button", { name: "Experimentos" }).click().catch(() => null);
await p.waitForTimeout(700);
console.log("experimentos abriu:", (await p.locator(".experiment-intro").count()) ? "sim" : "NAO");

console.log(problemas.length ? "PROBLEMAS:\n  " + [...new Set(problemas)].join("\n  ") : "console limpo");
await navegador.close();
