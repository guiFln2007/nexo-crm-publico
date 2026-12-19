// Classifica o "FE Acompanhamento Individual - AdsBorba" (Cakto) como
// MENTORIA e puxa a venda dele.
//
// Por que ele estava fora: é produto NOVO, com a primeira venda em 26/11. O
// CRM só importa venda de produto classificado numa linha aprovada, e produto
// que a sincronização acabou de descobrir nasce "a classificar" — fica no
// painel esperando decisão, e a venda não entra. Essa, de R$ 3.719,19, é do
// MESMO comprador da venda da TMB de R$ 2.100 do mesmo minuto (Marcos Brenno,
// 26/11 21:11 e 21:16): é uma venda da operação em dois checkouts.
//
//   node scripts/_classificar-acompanhamento.mjs            ensaio
//   node scripts/_classificar-acompanhamento.mjs --aplicar
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const BASE = "https://nexo-crm.nexoborba.workers.dev";
const APLICAR = process.argv.includes("--aplicar");
const PRODUTO = "15e9c6ee-864f-4f9b-81d0-77cf0a50496c";
const real = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

await comContasDeAuditoria(async (vars) => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ locale: "pt-BR" })).newPage();
  try {
    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_DONO_EMAIL);
      await c.nth(1).fill(vars.AUDIT_DONO_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }
    await p.waitForTimeout(1200);

    const pedir = (rota, corpo) => p.evaluate(async ({ rota, corpo }) => {
      const r = await fetch(rota, corpo ? {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
      } : { credentials: "same-origin" });
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    }, { rota, corpo });

    const lista = await pedir("/api/produtos");
    const achado = (lista.corpo.produtos ?? []).find((x) => x.external_id === PRODUTO);
    console.log(achado
      ? `produto: ${achado.name} · linha hoje: ${achado.line ?? "(a classificar)"} · ${achado.vendas ?? "?"} venda(s) no banco`
      : `produto ${PRODUTO} não apareceu na lista (${(lista.corpo.produtos ?? []).length} produtos)`);

    if (!APLICAR) { console.log("\nEnsaio. Rode com --aplicar."); return; }

    const r1 = await pedir("/api/produtos", { platform: "cakto", externalId: PRODUTO, line: "MENTORIA", inBuyerBase: false });
    console.log(`classificar: HTTP ${r1.status} ${JSON.stringify(r1.corpo).slice(0, 200)}`);

    const r2 = await pedir("/api/sync", { action: "cakto" });
    console.log(`importar Cakto: HTTP ${r2.status} ${JSON.stringify(r2.corpo).slice(0, 200)}`);
    const r3 = await pedir("/api/sync", { action: "pipeline" });
    console.log(`pipeline: HTTP ${r3.status} ${JSON.stringify(r3.corpo).slice(0, 220)}`);

    const d = await pedir("/api/dashboard");
    const f = d.corpo.financeiro ?? {};
    console.log(`\n${d.corpo.de} a ${d.corpo.ate}: ${real(f.liquidoCents)} · ${f.vendas} venda(s) · taxa ${real(f.taxasCents)}`);
    for (const x of f.porPlataforma ?? []) console.log(`  ${x.name}: ${real(x.liquido)} (${x.vendas})`);
  } finally { await b.close(); }
});
