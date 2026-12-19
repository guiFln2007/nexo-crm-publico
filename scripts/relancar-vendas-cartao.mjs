// Relança as duas vendas do cartão (as do Nubank) e prova que elas ficam.
//
// Elas foram lançadas em 25/11 pelo "Adicionar venda" e desapareceram em
// 26/11 às 09:01 UTC: a limpeza de produto fora de escopo
// (`removerVendasForaDeEscopo`) apagava toda venda sem produto na tabela
// `products`, e venda lançada na mão não tem produto nenhum — ninguém a
// importou. A rotina roda na sincronização diária, então a venda aparecia e
// horas depois sumia, sem nada no log.
//
// O conserto está em `lib/integracoes/gravar.ts` (só venda de origem `api`,
// `webhook` ou `csv` entra na limpeza). Este script relança as duas e, logo
// depois, DISPARA a sincronização de produtos de propósito: se o conserto
// estiver certo, elas continuam lá.
//
//   node scripts/relancar-vendas-cartao.mjs            ensaio
//   node scripts/relancar-vendas-cartao.mjs --lancar
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LANCAR = process.argv.includes("--lancar");
/* O dia em que elas foram lançadas na primeira vez. O valor e o mês são os
   que o Gui confirmou; o dia exato de cada compra ele ainda vai dizer, e a
   tela de Adicionar venda deixa corrigir. */
const DIA = arg("dia", "2026-11-25");
const real = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const p = await ctx.newPage();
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
    await p.waitForTimeout(1500);

    const dono = await p.evaluate(async () => {
      const r = await fetch("/api/crm", { credentials: "same-origin" });
      const j = await r.json();
      return j.state.ownerId;
    });

    const antes = await p.evaluate(async () => {
      const r = await fetch("/api/dashboard?de=2026-11-01&ate=2026-11-30&escopo=operacao", { credentials: "same-origin" });
      const j = await r.json();
      return { liquido: j.financeiro?.liquidoCents, vendas: j.financeiro?.vendas, porPlataforma: j.financeiro?.porPlataforma };
    });
    console.log(`novembro agora: ${real(antes.liquido)} · ${antes.vendas} venda(s)`);
    for (const x of antes.porPlataforma ?? []) console.log(`  ${x.name}: ${real(x.liquido)} (${x.vendas})`);

    if (!LANCAR) { console.log("\nEnsaio. Rode com --lancar."); return; }

    for (const n of [1, 2]) {
      const corpo = {
        nome: `Venda no cartao ${n} (identificar)`,
        email: `cartao-nubank-${n}@a-identificar.nexo`,
        produto: "Mentoria AdsBorba",
        plataforma: "Outro",
        data: DIA,
        closerId: dono,
        valorLiquidoCents: 500000,
        confirmado: true,
      };
      const saida = await p.evaluate(async (corpo) => {
        const r = await fetch("/api/vendas/manual", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corpo),
        });
        return { status: r.status, corpo: await r.json().catch(() => ({})) };
      }, corpo);
      console.log(`venda ${n}: HTTP ${saida.status} ${saida.corpo.ok ? `lançada (${saida.corpo.id})` : JSON.stringify(saida.corpo).slice(0, 160)}`);
    }

    /* A prova: rodar DE PROPÓSITO a rotina que tinha apagado as duas. */
    const sincronia = await p.evaluate(async () => {
      const r = await fetch("/api/sync", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "produtos" }),
      });
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    });
    console.log(`\nsincronização de produtos: HTTP ${sincronia.status} · vendas removidas por escopo: ${sincronia.corpo?.vendasRemovidas ?? "?"}`);

    const depois = await p.evaluate(async () => {
      const r = await fetch("/api/dashboard?de=2026-11-01&ate=2026-11-30&escopo=operacao", { credentials: "same-origin" });
      const j = await r.json();
      return { liquido: j.financeiro?.liquidoCents, vendas: j.financeiro?.vendas, porPlataforma: j.financeiro?.porPlataforma };
    });
    console.log(`\nnovembro depois: ${real(depois.liquido)} · ${depois.vendas} venda(s)`);
    for (const x of depois.porPlataforma ?? []) console.log(`  ${x.name}: ${real(x.liquido)} (${x.vendas})`);
    const naMao = (depois.porPlataforma ?? []).find((x) => /mão/i.test(x.name));
    if (naMao && naMao.liquido === 1_000_000) console.log("\nas duas vendas do cartão estão de pé DEPOIS da sincronização.");
    else console.log("\nATENÇÃO: as vendas na mão não somam R$ 10.000 depois da sincronização.");
  } finally {
    await navegador.close();
  }
});
