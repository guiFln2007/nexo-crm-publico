// O RETRATO de um card, antes de qualquer limpeza.
//
// Arquivar o pipeline é reversível, mas reversível não é o mesmo que ter o caso
// na mão: a revisão das métricas precisa comparar "esperado x mostrado" sobre
// um lead que passou pelo sistema INTEIRO, e esse lead é o que está no pipeline
// agora. Então ele é retratado primeiro, em arquivo, fora do versionamento
// (`backups-local/` está no `.gitignore` — o card tem nome, telefone e e-mail
// de uma pessoa de verdade).
//
// Só leitura. Não grava nada no CRM.
//
//   node scripts/retrato-do-card.mjs --de="SDR Um"
//   node scripts/retrato-do-card.mjs --de="SDR Um" --etapa=won
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const DE = arg("de", "");
const ETAPA = arg("etapa", "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

function d1(sql) {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}

const estado = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
const porId = new Map((estado.members || []).map((m) => [m.id, m.name]));
const nomeDe = (id) => (id ? porId.get(id) || `(${String(id).slice(0, 8)})` : "—");
const contatos = new Map((estado.contacts || []).map((c) => [c.id, c]));

/* SEM `--de` o retrato é do PIPELINE INTEIRO, e por isso a busca por nome só
   acontece quando há nome: `"".includes("")` é verdadeiro para todo mundo, e a
   primeira versão disto escolheu o primeiro membro da lista e relatou "nenhum
   card de Dono" com três cards na tela. */
const quem = DE ? (estado.members || []).find((m) => (m.name || "").toLowerCase().includes(DE.toLowerCase())) : null;
if (DE && !quem) { console.log(`não achei ninguém com "${DE}" no nome.`); process.exit(2); }

/* O card dele é o que ele CRIOU (`ownerId`) ou em que ele é o SDR. As duas
   coisas, porque quem cadastra e quem é carimbado como SDR da call podem ser
   pessoas diferentes — e a conta do Desempenho usa a segunda. */
const cards = (estado.deals || []).filter((d) => {
  if (quem && d.ownerId !== quem.id && d.sdrId !== quem.id) return false;
  if (ETAPA && d.stage !== ETAPA) return false;
  return !d.deletedAt;
});

if (!cards.length) { console.log(`nenhum card${quem ? ` de ${quem.name}` : ""}${ETAPA ? ` em ${ETAPA}` : ""}.`); process.exit(0); }

const retrato = { quando: new Date().toISOString(), procurado: DE, etapa: ETAPA || "(todas)", cards: [] };

for (const d of cards) {
  const c = contatos.get(d.contactId) || {};
  const calls = (estado.meetings || []).filter((m) => m.dealId === d.id);
  const relatos = (estado.feedback || []).filter((f) => f.dealId === d.id);
  const tarefas = (estado.tasks || []).filter((t) => t.dealId === d.id);
  const vendasNoDoc = (estado.sales || []).filter((s) => s.dealId === d.id);
  const seguimentos = (estado.followups || []).filter((f) => f.id === d.followupId || f.dealId === d.id);
  retrato.cards.push({ deal: d, contato: c, calls, relatos, tarefas, vendasNoDoc, seguimentos });

  console.log(`\n=== ${c.name || "(sem nome)"} · ${d.stage} · ${d.project}`);
  console.log(`    card ${d.id}`);
  console.log(`    responsável ${nomeDe(d.ownerId)} · SDR ${nomeDe(d.sdrId)} · closer ${nomeDe(d.closerId)}`);
  console.log(`    valor ${(d.value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · origem ${d.source} · funil ${(estado.funnels || []).find((f) => f.id === d.funnelId)?.name || "—"}`);
  if (d.winReason) console.log(`    motivo do WIN: ${d.winReason}`);
  if (d.lossReason) console.log(`    motivo da perda: ${d.lossReason}`);
  console.log(`    criado em ${d.createdAt} · atualizado ${d.updatedAt}${d.wonAt ? ` · wonAt ${d.wonAt}` : ""}`);

  console.log("    LINHA DO TEMPO");
  for (const h of [...(d.history || [])].sort((a, b) => a.at.localeCompare(b.at))) {
    console.log(`      ${h.at}  ${h.actor} — ${h.text}`);
  }
  if (calls.length) {
    console.log("    CALLS");
    for (const m of calls) {
      console.log(`      ${m.start} (${m.duration} min) · closer ${nomeDe(m.ownerId)} · ${m.status} · criada ${m.createdAt}`);
    }
  }
  if (relatos.length) {
    console.log("    RELATOS");
    for (const f of relatos) console.log(`      ${f.at} · ${f.kind} · ${nomeDe(f.memberId || f.ownerId)} · ${(f.notes || f.pitch || "").slice(0, 80)}`);
  }
  if (vendasNoDoc.length) {
    console.log("    VENDAS NO DOCUMENTO");
    for (const s of vendasNoDoc) console.log(`      ${s.id} · ${(s.amount / 100).toFixed(2)} · ${s.platform} · ${s.method}`);
  }
}

/* A venda de verdade mora na TABELA `sales`, e não no documento: é dela que
   sai o dinheiro do Desempenho. */
const ids = cards.map((d) => `'${d.id}'`).join(",");
const vendas = d1(`SELECT id, deal_id, product_name, gross_cents, net_cents, partner_cents, fee_cents,
                          status, platform, paid_at, archived_at
                     FROM sales WHERE deal_id IN (${ids})`);
retrato.vendasNaTabela = vendas;
if (vendas.length) {
  console.log("\n=== VENDAS NA TABELA `sales` (é daqui que sai o dinheiro)");
  for (const v of vendas) {
    console.log(`    ${v.product_name} · bruto ${(v.gross_cents / 100).toFixed(2)} · líquido ${(v.net_cents / 100).toFixed(2)} · sócio ${(v.partner_cents / 100).toFixed(2)} · ${v.status} · ${v.platform} · pago ${v.paid_at}${v.archived_at ? " · ARQUIVADA" : ""}`);
  }
} else {
  console.log("\n=== NENHUMA venda na tabela `sales` para estes cards.");
}

retrato.reset = estado.reset ? { em: estado.reset.em, por: estado.reset.por } : null;
console.log(`\nreset da operação: ${retrato.reset ? retrato.reset.em : "nenhum"}`);

mkdirSync("backups-local", { recursive: true });
const arquivo = join("backups-local", `retrato-card-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(arquivo, JSON.stringify(retrato, null, 2), "utf8");
console.log(`\nretrato: ${arquivo} (${cards.length} card(s), fora do versionamento)`);
