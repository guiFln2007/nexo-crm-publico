// "Puxa tudo de novo": catálogo, Cakto, TMB, pipeline e reconciliação de
// estorno — pela mesma rota que o botão da tela usa.
//
// Depois diz o número do mês, para dar para comparar antes e depois.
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
    const chamar = (action) => p.evaluate(async (action) => {
      const r = await fetch("/api/sync", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    }, action);

    for (const action of ["tudo", "reconciliar"]) {
      const r = await chamar(action);
      console.log(`${action}: HTTP ${r.status} ${JSON.stringify(r.corpo).slice(0, 420)}`);
    }

    const d = await p.evaluate(async () => (await fetch("/api/dashboard", { credentials: "same-origin" })).json());
    const f = d.financeiro ?? {};
    console.log(`\n${d.de} a ${d.ate}: ${real(f.liquidoCents)} · ${f.vendas} venda(s) · taxa ${real(f.taxasCents)}`);
    for (const x of f.porPlataforma ?? []) console.log(`  ${x.name}: ${real(x.liquido)} (${x.vendas})`);
  } finally { await b.close(); }
});
