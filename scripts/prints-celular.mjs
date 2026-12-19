// Print de cada tela no celular, no topo e rolado no meio.
//
// Diferente do `auditoria-celular.mjs`, que MEDE (largura, estouro, elemento
// culpado): aqui o objetivo é só olhar. Medir não pega proporção — cabeçalho
// de 170px, select com texto grande ao lado de rótulo miúdo e card de altura
// diferente passam em qualquer medição de largura e continuam feios.
//
// Rolado no meio importa tanto quanto o topo: é lá que se vê o cabeçalho
// passando por cima do conteúdo.
//
//   node scripts/prints-celular.mjs --rodada=antes
//   node scripts/prints-celular.mjs --rodada=depois --base=https://...
//   node scripts/prints-celular.mjs --so=dashboard --quem=closer
import { webkit, devices } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const RODADA = arg("rodada", "antes");
const SO = arg("so", "");
const QUEM = arg("quem", "dono");
const PASTA = join("auditoria-celular", RODADA);

const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = { dono: "AUDIT_DONO", sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER" }[QUEM];
if (!vars[CHAVE + "_EMAIL"]) throw new Error(`Sem a conta ${QUEM} no .dev.vars. Rode contas-auditoria.mjs --criar.`);

// As telas que a equipe abre todo dia, na ordem em que o menu as mostra.
const TELAS = [
  { id: "dashboard", rotulo: "Visão geral" },
  { id: "pipeline", rotulo: "Pipeline de vendas" },
  { id: "leads", rotulo: "Leads" },
  { id: "agenda", rotulo: "Agenda" },
  { id: "tasks", rotulo: "Tarefas" },
  { id: "compradores", rotulo: "Compradores" },
  { id: "finance", rotulo: "Financeiro" },
  { id: "metricas", rotulo: "Métricas" },
  { id: "experiments", rotulo: "Desempenho" },
  { id: "funnels", rotulo: "Origens e funis" },
  { id: "team", rotulo: "Equipe" },
].filter((t) => !SO || t.id.includes(SO));

mkdirSync(PASTA, { recursive: true });
const browser = await webkit.launch();
const ctx = await browser.newContext({
  ...devices["iPhone 13"], viewport: { width: 390, height: 844 },
  ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
});
const pagina = await ctx.newPage();
pagina.setDefaultTimeout(25_000);

/* O console é prova tanto quanto o print: `curl 200` e até uma tela bonita
   convivem com um `ReferenceError` que derrubou metade da árvore do React.
   Tudo o que aparecer aqui é listado no fim. */
const erros = [];
pagina.on("pageerror", (e) => erros.push(`pageerror: ${e.message}`));
pagina.on("console", (m) => {if (m.type() === "error") erros.push(`console: ${m.text()}`);});
/* Qual recurso falhou, e não só "falhou": sem a URL o 500 vira adivinhação. */
pagina.on("response", (r) => {
  if (r.status() < 400) return;
  try { erros.push(`${r.status()} ${new URL(r.url()).pathname}`); } catch { /* url estranha */ }
});

await pagina.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await pagina.waitForSelector(".boot input, .app", { timeout: 40_000 });
if (!(await pagina.locator(".app").count())) {
  const campos = pagina.locator(".boot input");
  await campos.nth(0).fill(vars[CHAVE + "_EMAIL"]);
  await campos.nth(1).fill(vars[CHAVE + "_SENHA"]);
  await pagina.getByRole("button", { name: /^\s*entrar/i }).first().click();
  await pagina.waitForSelector(".app", { timeout: 40_000 });
}
console.log(`entrou como ${QUEM} em ${BASE}`);

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

for (const t of TELAS) {
  try {
    const gaveta = pagina.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) {
      await gaveta.first().click();
      await dormir(450);
    }
    const item = pagina.getByRole("button", { name: t.rotulo, exact: true }).first();
    if (!(await item.count())) {
      // Tela que este papel não vê: registra e segue.
      console.log(`  (sem acesso) ${t.id}`);
      const fundo = pagina.locator(".sidebar-fundo, .sidebar-overlay");
      if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().click().catch(() => null);
      continue;
    }
    await item.click();
    await dormir(2200);
    // Altura do cabeçalho e se ele é transparente: os dois números do pedido.
    const topo = await pagina.evaluate(() => {
      const h = document.querySelector(".topbar");
      if (!h) return null;
      const r = h.getBoundingClientRect();
      const s = getComputedStyle(h);
      return {
        altura: Math.round(r.height),
        fundo: s.backgroundColor,
        blur: s.backdropFilter && s.backdropFilter !== "none" ? s.backdropFilter : "sem blur",
      };
    });
    await pagina.screenshot({ path: join(PASTA, `${t.id}-topo.png`) });
    await pagina.evaluate(() => window.scrollTo(0, Math.round(document.body.scrollHeight / 3)));
    await dormir(700);
    await pagina.screenshot({ path: join(PASTA, `${t.id}-meio.png`) });
    await pagina.evaluate(() => window.scrollTo(0, 0));
    console.log(`  ${t.id}: cabeçalho ${topo?.altura}px, fundo ${topo?.fundo}, ${topo?.blur}`);
  } catch (e) {
    console.log(`  ERRO ${t.id}: ${e.message.slice(0, 120)}`);
  }
}

/* Os dois estados que só existem no celular: a folha de filtros e o botão
   flutuante. Eles substituíram, respectivamente, meia tela de controles e
   duas linhas de cabeçalho — e nenhum print do menu os mostraria abertos. */
for (const t of [{id: "dashboard", rotulo: "Visão geral"}, {id: "pipeline", rotulo: "Pipeline de vendas"}]) {
  try {
    const gaveta = pagina.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) {await gaveta.first().click(); await dormir(450);}
    await pagina.getByRole("button", {name: t.rotulo, exact: true}).first().click();
    await dormir(2000);
    await pagina.getByRole("button", {name: /Filtros/}).first().click();
    await dormir(700);
    await pagina.screenshot({path: join(PASTA, `${t.id}-folha-filtros.png`)});
    const altura = await pagina.locator(".folha").evaluate((el) => Math.round(el.getBoundingClientRect().height)).catch(() => 0);
    await pagina.getByRole("button", {name: /Aplicar/}).click();
    await dormir(600);
    await pagina.locator(".fab").click();
    await dormir(500);
    await pagina.screenshot({path: join(PASTA, `${t.id}-acoes.png`)});
    const acoes = await pagina.locator(".fab-folha button").allInnerTexts().catch(() => []);
    await pagina.keyboard.press("Escape").catch(() => null);
    console.log(`  ${t.id}: folha de ${altura}px · botão flutuante com ${acoes.length ? acoes.join(" / ") : "ação única"}`);
  } catch (e) {
    console.log(`  ERRO estados ${t.id}: ${e.message.slice(0, 120)}`);
  }
}

await browser.close();
console.log(`prints em ${PASTA}`);
if (erros.length) {
  console.log(`
${erros.length} erro(s) no console:`);
  for (const e of [...new Set(erros)].slice(0, 12)) console.log(`  ${e.slice(0, 200)}`);
} else console.log("console limpo nas telas visitadas.");
