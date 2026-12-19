// O número que a Visão geral mostra AGORA, na janela padrão dela (o mês até
// hoje), e o do mês fechado. Serve para conferir depois de mexer em venda.
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const BASE = "https://nexo-crm.nexoborba.workers.dev";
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
    for (const [rotulo, q] of [["janela padrão (mês até hoje)", ""], ["novembro fechado", "?de=2026-11-01&ate=2026-11-30"]]) {
      const d = await p.evaluate(async (q) => {
        const r = await fetch(`/api/dashboard${q}`, { credentials: "same-origin" });
        return r.json();
      }, q);
      const f = d.financeiro ?? {};
      console.log(`\n${rotulo}  (${d.de} a ${d.ate})`);
      console.log(`  faturamento depois das taxas: ${real(f.liquidoCents)} · ${f.vendas} venda(s)`);
      console.log(`  bruto: ${real(f.receitaCents)} · taxa de plataforma: ${real(f.taxasCents)} · ticket: ${real(f.ticketCents)}`);
      for (const x of f.porPlataforma ?? []) console.log(`  ${x.name}: ${real(x.liquido)} (${x.vendas})`);
    }
  } finally { await b.close(); }
});
