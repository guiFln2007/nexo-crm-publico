// Arquiva as vendas que não são de mentoria e não têm lead no pipeline.
//
// A regra do CRM mudou em 20/11/2026: ele é o CRM da MENTORIA. Venda de low
// ticket (LTA, LTG, RatoAds) só interessa aqui quando é DOWNSELL — quando quem
// comprou já era um lead do pipeline — ou quando o closer registra na mão.
// O resto entrava, avisava no celular e somava no dashboard sem ter nada a ver
// com o comercial.
//
// Arquivar é exclusão SUAVE: a linha continua em `sales` com `archived_at`
// preenchido, fora do dashboard, do faturamento e do aviso. `--desarquivar`
// desfaz tudo.
//
//   node scripts/arquivar-fora-de-escopo.mjs               ensaio
//   node scripts/arquivar-fora-de-escopo.mjs --gravar      executa
//   node scripts/arquivar-fora-de-escopo.mjs --desarquivar desfaz
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const GRAVAR = process.argv.includes("--gravar");
const DESFAZER = process.argv.includes("--desarquivar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const LINHA_MENTORIA = "MENTORIA";
/* `--linhas=LTG,RATO_ADS` restringe a quais linhas a ação se aplica. É o que
   permite voltar atrás só numa delas, sem desfazer o resto. */
const PEDIDO = (process.argv.find((a) => a.startsWith("--linhas=")) ?? "").slice(9);
const LINHAS = PEDIDO ? PEDIDO.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean) : null;
const filtroDeLinha = LINHAS ? ` AND s.line IN (${LINHAS.map((l) => `'${l}'`).join(",")})` : "";

function d1(sql, porArquivo = false) {
  const args = [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json"];
  if (porArquivo) {
    const arquivo = join(".sites-runtime", "arquivar.sql");
    writeFileSync(arquivo, sql, "utf8");
    args.push("--file", arquivo);
  } else args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const dinheiro = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const soDigitos = (v) => String(v || "").replace(/\D/g, "");

// --- desfazer --------------------------------------------------------------
if (DESFAZER) {
  const onde = `archived_at IS NOT NULL${LINHAS ? ` AND line IN (${LINHAS.map((l) => `'${l}'`).join(",")})` : ""}`;
  const antes = d1(`SELECT COUNT(*) n FROM sales WHERE ${onde}`).results[0].n;
  d1(`UPDATE sales SET archived_at = NULL WHERE ${onde}`, true);
  console.log(`${antes} venda(s) desarquivadas${LINHAS ? ` (${LINHAS.join(", ")})` : ""}. Voltaram para o dashboard.`);
  process.exit(0);
}

// --- quem é lead do pipeline ----------------------------------------------
//
// Lead é contato com card VIVO: card na lixeira não conta, senão os 116 que a
// importação criou sozinha (e que foram para a lixeira em 20/11) fariam toda
// venda de low ticket parecer downsell.
const doc = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id = 'main'").results[0].data);
const vivos = new Set((doc.deals ?? []).filter((d) => !d.deletedAt).map((d) => d.contactId));
const emails = new Set(), fones = new Set();
for (const c of doc.contacts ?? []) {
  if (!vivos.has(c.id)) continue;
  if (c.email) emails.add(String(c.email).toLowerCase().trim());
  const f = soDigitos(c.phone);
  if (f.length >= 10) fones.add(f.slice(-10));
}
console.log(`Pipeline: ${vivos.size} card(s) vivo(s), ${emails.size} e-mail(s) e ${fones.size} telefone(s) de lead.`);

// --- vendas fora da mentoria ----------------------------------------------
const { results: candidatas } = d1(
  `SELECT s.id, s.line, s.product_name, s.status, s.paid_at, s.gross_cents, s.net_cents, s.source, s.deal_id,
          b.email AS email, b.phone AS phone
     FROM sales s LEFT JOIN buyers b ON b.id = s.buyer_id
    WHERE s.line <> '${LINHA_MENTORIA}' AND s.archived_at IS NULL${filtroDeLinha}`,
);

const arquivar = [], mantidas = [];
for (const v of candidatas) {
  // Venda registrada na mão, ou já ligada a um card, nunca é arquivada: ela
  // entrou porque alguém decidiu que entrava.
  const manual = v.source === "manual" || !!v.deal_id;
  const email = String(v.email || "").toLowerCase().trim();
  const fone = soDigitos(v.phone);
  const downsell = (!!email && emails.has(email)) || (fone.length >= 10 && fones.has(fone.slice(-10)));
  (manual || downsell ? mantidas : arquivar).push({ ...v, motivo: manual ? "manual" : "downsell" });
}

// --- o que muda no mês -----------------------------------------------------
const mes = new Date().toISOString().slice(0, 7);
const noMes = (v) => v.status === "aprovada" && String(v.paid_at || "").slice(0, 7) === mes;
const some = (lista, campo) => lista.reduce((n, v) => n + Number(v[campo] || 0), 0);
const alvoMes = arquivar.filter(noMes);

const porProduto = new Map();
for (const v of arquivar) {
  const k = `${v.line} · ${v.product_name}`;
  const x = porProduto.get(k) ?? { n: 0, bruto: 0, aprovadas: 0 };
  x.n++; if (v.status === "aprovada") { x.aprovadas++; x.bruto += Number(v.gross_cents || 0); }
  porProduto.set(k, x);
}

console.log(`\nFora da mentoria: ${candidatas.length} venda(s).`);
console.log(`  mantidas:  ${mantidas.length} (${mantidas.filter((v) => v.motivo === "downsell").length} downsell, ${mantidas.filter((v) => v.motivo === "manual").length} manual/ligada a card)`);
console.log(`  a arquivar: ${arquivar.length}\n`);
for (const [k, x] of [...porProduto.entries()].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`  ${k.padEnd(48).slice(0, 48)} ${String(x.n).padStart(4)} (${x.aprovadas} aprovadas, ${dinheiro(x.bruto)})`);
}
console.log(`\nDashboard de ${mes}: sai ${alvoMes.length} venda(s), ${dinheiro(some(alvoMes, "gross_cents"))} de receita e ${dinheiro(some(alvoMes, "net_cents"))} de caixa.`);

if (!GRAVAR) {
  console.log("\nEnsaio. Rode com --gravar para arquivar.");
  process.exit(0);
}

const agora = new Date().toISOString();
const linhas = arquivar.map((v) => v.id);
const sql = [];
for (let i = 0; i < linhas.length; i += 200) {
  const lote = linhas.slice(i, i + 200).map((id) => `'${id.replace(/'/g, "''")}'`).join(",");
  sql.push(`UPDATE sales SET archived_at = '${agora}' WHERE id IN (${lote});`);
}
d1(sql.join("\n"), true);
const conferir = d1("SELECT COUNT(*) n FROM sales WHERE archived_at IS NOT NULL").results[0].n;
console.log(`\nArquivadas: ${conferir}. Para desfazer: node scripts/arquivar-fora-de-escopo.mjs --desarquivar`);
