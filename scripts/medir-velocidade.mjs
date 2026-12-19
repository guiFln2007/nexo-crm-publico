// Quanto tempo leva para trocar de tela — e o que é rede, o que é desenho.
//
// A queixa é "clico numa tela, depois em outra, e demora, sem nada
// aparecendo". Antes de mexer em cache, prefetch ou índice, é preciso saber
// ONDE o tempo vai: se é a rede (quantas requisições, de que tamanho, quanto
// o worker e o D1 demoram) ou o navegador montando a tela.
//
//   node scripts/medir-velocidade.mjs                         local
//   node scripts/medir-velocidade.mjs --base=https://...      publicado
//   node scripts/medir-velocidade.mjs --rede=4g               com 4G emulado
//   node scripts/medir-velocidade.mjs --rodada=depois         grava para comparar
//
// O 4G é emulado no Chromium pelo CDP (perfil comum: 4 Mb/s de descida,
// 3 Mb/s de subida, 70 ms de ida e volta). No WebKit não existe CDP, então
// lá a lentidão da rede entra como atraso por requisição — aproximação
// honesta, e a comparação entre antes e depois continua válida porque as
// duas rodadas usam o mesmo atraso.
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const REDE = arg("rede", "4g");
const RODADA = arg("rodada", "antes");
const QUEM = arg("quem", "dono");
const PASTA = "medicoes";

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = { dono: "AUDIT_DONO", sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER" }[QUEM];

/* As telas que a equipe abre todo dia, e o que prova que cada uma terminou de
   carregar — não basta o clique: o tempo que interessa é até o conteúdo
   aparecer. */
const TELAS = [
  { id: "dashboard", rotulo: "Visão geral", pronto: ".overview-summary .metric, .metrics-grid .metric" },
  { id: "pipeline", rotulo: "Pipeline de vendas", pronto: ".kanban .kanban-column" },
  { id: "leads", rotulo: "Leads", pronto: "table tbody tr, .empty" },
  { id: "agenda", rotulo: "Agenda", pronto: ".cal-grade .cal-bloco" },
  { id: "finance", rotulo: "Financeiro", pronto: ".panel" },
  { id: "experiments", rotulo: "Desempenho", pronto: ".desemp-tabela, .tabs" },
];

const APARELHOS = [
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, cdp: true },
  { nome: "iphone", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, cdp: false },
];

/** Perfil de 4G: o que a operadora entrega num celular em movimento. */
const QUATRO_G = {
  downloadThroughput: Math.round((4 * 1024 * 1024) / 8),
  uploadThroughput: Math.round((3 * 1024 * 1024) / 8),
  latency: 70,
};

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(PASTA, { recursive: true });
const linhas = [];

for (const ap of APARELHOS) {
  const browser = await ap.motor.launch();
  const ctx = await browser.newContext({ ...ap.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40_000);

  // Cada requisição que sai, com tamanho e tempo.
  let pedidos = [];
  p.on("response", async (r) => {
    try {
      const u = new URL(r.url());
      if (!u.pathname.startsWith("/api/")) return;
      const req = r.request();
      const t = req.timing();
      const corpo = await r.body().catch(() => null);
      pedidos.push({
        rota: u.pathname + (u.search ? "?" + u.search.slice(1).split("&")[0] : ""),
        status: r.status(),
        bytes: corpo ? corpo.length : 0,
        ms: t && t.responseEnd > 0 ? Math.round(t.responseEnd - t.requestStart) : 0,
      });
    } catch { /* resposta que sumiu antes de ler não entra na conta */ }
  });

  if (REDE === "4g" && ap.cdp) {
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, ...QUATRO_G });
  } else if (REDE === "4g") {
    // WebKit: o atraso entra na mão, por requisição.
    await p.route("**/api/**", async (rota) => { await dormir(70); await rota.continue(); });
  }

  try {
    const t0 = Date.now();
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars[CHAVE + "_EMAIL"]);
      await c.nth(1).fill(vars[CHAVE + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }
    await p.waitForSelector(".sidebar, .mobile-menu", { timeout: 30_000 }).catch(() => null);
    await dormir(2500);
    linhas.push({ aparelho: ap.nome, tela: "(entrar)", ms: Date.now() - t0, requisicoes: pedidos.length,
      kb: Math.round(pedidos.reduce((v, x) => v + x.bytes, 0) / 1024), rede: Math.max(0, ...pedidos.map((x) => x.ms)), detalhe: "" });

    // Duas voltas: a primeira é a primeira vez; a segunda é a troca de volta
    // para uma tela já visitada, que é onde o cache deveria aparecer.
    for (const volta of [1, 2]) {
      for (const t of TELAS) {
        pedidos = [];
        const gaveta = p.locator(".icon-btn.mobile-menu");
        if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().click(); await dormir(350); }
        const item = p.getByRole("button", { name: t.rotulo, exact: true }).first();
        if (!(await item.count())) continue;

        /* O mouse passa pelo item antes do clique, como na vida real — é o
           que dispara o prefetch do código e dos dados daquela tela. */
        await item.hover().catch(() => null);
        await dormir(250);
        const inicio = Date.now();
        await item.click();
        // O tempo que conta é até o conteúdo aparecer, não até o clique.
        await p.waitForSelector(t.pronto, { timeout: 40_000 }).catch(() => null);
        const total = Date.now() - inicio;
        await dormir(900);

        const bytes = pedidos.reduce((v, x) => v + x.bytes, 0);
        const redeMs = pedidos.length ? Math.max(...pedidos.map((x) => x.ms)) : 0;
        linhas.push({
          aparelho: ap.nome, tela: `${t.rotulo}${volta === 2 ? " (de volta)" : ""}`,
          ms: total, requisicoes: pedidos.length, kb: Math.round(bytes / 1024), rede: redeMs,
          detalhe: pedidos.map((x) => `${x.rota.split("?")[0]} ${Math.round(x.bytes / 1024)}kB/${x.ms}ms`).join(" · ").slice(0, 150),
        });
      }
    }
  } catch (e) {
    linhas.push({ aparelho: ap.nome, tela: "ERRO", ms: 0, requisicoes: 0, kb: 0, rede: 0, detalhe: e.message.slice(0, 120) });
  }
  await browser.close();
}

// --- a tabela ---------------------------------------------------------------
const cab = ["aparelho", "tela", "total", "req", "baixado", "maior resposta", "desenho"];
const linha = (c) => `| ${c.join(" | ")} |`;
const fora = [linha(cab), linha(cab.map(() => "---"))];
for (const l of linhas) {
  fora.push(linha([l.aparelho, l.tela, `${l.ms} ms`, String(l.requisicoes), `${l.kb} kB`, `${l.rede} ms`, `${Math.max(0, l.ms - l.rede)} ms`]));
}
const texto = fora.join("\n");
console.log(`\nTroca de tela em ${BASE} — rede ${REDE}\n`);
console.log(texto);

const arquivo = join(PASTA, `${RODADA}.json`);
writeFileSync(arquivo, JSON.stringify({ base: BASE, rede: REDE, em: new Date().toISOString(), linhas }, null, 2), "utf8");
writeFileSync(join(PASTA, `${RODADA}.md`), texto + "\n", "utf8");
console.log(`\ngravado em ${arquivo}`);

// Comparação, quando já existe a rodada anterior.
const anterior = join(PASTA, "antes.json");
if (RODADA !== "antes" && existsSync(anterior)) {
  const antes = JSON.parse(readFileSync(anterior, "utf8")).linhas;
  console.log("\nANTES → DEPOIS\n");
  console.log(linha(["aparelho", "tela", "antes", "depois", "diferença"]));
  console.log(linha(["---", "---", "---", "---", "---"]));
  for (const l of linhas) {
    const a = antes.find((x) => x.aparelho === l.aparelho && x.tela === l.tela);
    if (!a) continue;
    const delta = l.ms - a.ms;
    console.log(linha([l.aparelho, l.tela, `${a.ms} ms`, `${l.ms} ms`, `${delta > 0 ? "+" : ""}${delta} ms`]));
  }
}
