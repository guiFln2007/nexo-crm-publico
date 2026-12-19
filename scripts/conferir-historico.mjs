// Conferência do histórico INTEIRO: as duas plataformas contra o banco.
//
// A pergunta que ela responde é uma só: toda venda que já existiu na Cakto e
// na TMB está no CRM? E, quando não está, por quê — porque a regra de escopo
// mandou ficar de fora, ou porque se perdeu?
//
// Três passos, e o primeiro é o único que fala com a internet:
//
//   node scripts/historico/rodar.mjs <arquivo.json>   puxa as APIs (uma vez)
//   node scripts/conferir-historico.mjs --api=<arquivo.json>   compara
//   node scripts/conferir-historico.mjs --api=<arquivo.json> --importar
//
// O puxão fica guardado em arquivo porque a Cakto limita por IP e porque
// conferir de novo não precisa de rede. O `--importar` entra só no que
// faltar, e entra pela MESMA porta de sempre (`upsertSale`, pela rota
// `/api/sync`), então a regra de escopo continua valendo — low ticket sem
// lead no pipeline não é "venda faltando", é venda que não é deste CRM.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const API = arg("api", "");
const IMPORTAR = process.argv.includes("--importar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
if (!API) throw new Error("uso: node scripts/conferir-historico.mjs --api=<arquivo.json>");

function d1(sql) {
  const args = [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql];
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const dinheiro = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const mes = (iso) => String(iso || "").slice(0, 7) || "sem-data";

// --- o que as plataformas dizem -------------------------------------------
const { vendas, puxadoEm } = JSON.parse(readFileSync(API, "utf8"));
console.log(`API: ${vendas.length} pedidos, puxados em ${puxadoEm}.`);

// --- o catálogo, que é quem diz a linha de cada produto --------------------
//
// A linha não vem da plataforma: vem da classificação feita aqui, em
// `products`. Sem ela não dá para separar mentoria de low ticket, e é essa
// separação que decide o que DEVERIA estar no banco.
const catalogo = new Map();
for (const p of d1("SELECT platform, external_id, line, name FROM products").results) {
  catalogo.set(`${p.platform}:${p.external_id}`, p);
}
const linhaDe = (v) => catalogo.get(`${v.platform}:${v.productExternalId}`)?.line ?? "A_CLASSIFICAR";

// --- o que o banco tem ------------------------------------------------------
//
// Ativas E arquivadas: arquivada não é ausente, é escondida do dashboard. Uma
// conferência que ignorasse `archived_at` acusaria 1.660 vendas "faltando"
// que estão todas aqui.
const noBanco = new Map();
for (const s of d1(`SELECT platform, order_id, line, status, gross_cents, net_cents,
                           original_currency, original_gross_cents, original_net_cents,
                           created_at, paid_at, archived_at FROM sales`).results) {
  noBanco.set(`${s.platform}:${s.order_id}`, s);
}
console.log(`Banco: ${noBanco.size} vendas (ativas + arquivadas).`);

// --- comparação mês a mês ---------------------------------------------------
const chaveDe = (plataforma, linha, m, status) => [plataforma, linha === "MENTORIA" ? "mentoria" : "fora", m, status].join("|");
const tabela = new Map();
const pegar = (k) => {
  if (!tabela.has(k)) tabela.set(k, { api: { n: 0, bruto: 0, liquido: 0 }, banco: { n: 0, bruto: 0, liquido: 0 }, faltando: [] });
  return tabela.get(k);
};

for (const v of vendas) {
  const linha = linhaDe(v);
  const k = chaveDe(v.platform, linha, mes(v.createdAt), v.status);
  const alvo = pegar(k);
  alvo.api.n++;
  alvo.api.bruto += v.grossCents;
  alvo.api.liquido += v.netCents;
  if (!noBanco.has(`${v.platform}:${v.orderId}`)) alvo.faltando.push(v);
}
/* Dinheiro, dos dois lados, na MESMA moeda.
   A API devolve o pedido na moeda em que ele foi pago; o banco guarda tudo em
   real, convertido pela PTAX do dia, e guarda o valor original ao lado. Somar
   um contra o outro fazia a mentoria de novembro acusar quase R$ 5 mil de
   diferenca com a MESMA quantidade de vendas dos dois lados - era a venda em
   dolar, comparada com ela mesma ja convertida. Quando o banco sabe que a
   venda nasceu em outra moeda, a comparacao usa o valor original. */
const bancoNaMoedaDaApi = (s) => (
  s.original_currency && s.original_gross_cents !== null
    ? { bruto: s.original_gross_cents, liquido: s.original_net_cents ?? s.net_cents }
    : { bruto: s.gross_cents, liquido: s.net_cents }
);

for (const s of noBanco.values()) {
  const k = chaveDe(s.platform, s.line, mes(s.created_at), s.status);
  const alvo = pegar(k);
  const m = bancoNaMoedaDaApi(s);
  alvo.banco.n++;
  alvo.banco.bruto += m.bruto;
  alvo.banco.liquido += m.liquido;
}

// --- a tabela de diferenças -------------------------------------------------
const linhas = [...tabela.entries()]
  .map(([k, v]) => {
    const [plataforma, escopo, m, status] = k.split("|");
    return { plataforma, escopo, mes: m, status, ...v, dif: v.api.n - v.banco.n };
  })
  .sort((a, b) => a.plataforma.localeCompare(b.plataforma) || a.mes.localeCompare(b.mes) || a.status.localeCompare(b.status));

const comDiferenca = linhas.filter((l) => l.dif !== 0 || Math.abs(l.api.bruto - l.banco.bruto) > 100);
console.log("");
console.log("DIFERENÇAS (mês a mês, por plataforma, escopo e status)");
console.log("plataforma escopo    mês      status        API   banco   dif   bruto API        bruto banco");
for (const l of comDiferenca) {
  console.log(
    l.plataforma.padEnd(10) + " " + l.escopo.padEnd(9) + " " + l.mes.padEnd(8) + " " + l.status.padEnd(12)
    + String(l.api.n).padStart(5) + String(l.banco.n).padStart(8) + String(l.dif).padStart(6) + "   "
    + dinheiro(l.api.bruto).padStart(16) + dinheiro(l.banco.bruto).padStart(18),
  );
}
if (!comDiferenca.length) console.log("  (nenhuma: quantidade e bruto batem em todos os meses)");

// --- quem está faltando, e se deveria estar ---------------------------------
const faltando = linhas.flatMap((l) => l.faltando);
const mentoriaFaltando = faltando.filter((v) => linhaDe(v) === "MENTORIA");
const foraFaltando = faltando.filter((v) => linhaDe(v) !== "MENTORIA");

console.log("");
console.log(`FALTANDO no banco: ${faltando.length} pedido(s).`);
console.log(`  mentoria (tem de entrar):        ${mentoriaFaltando.length}`);
console.log(`  fora do escopo (só se downsell): ${foraFaltando.length}`);
for (const v of mentoriaFaltando.slice(0, 40)) {
  console.log(`  ! ${v.platform} ${v.orderId} ${mes(v.createdAt)} ${v.status.padEnd(11)} ${dinheiro(v.grossCents).padStart(14)}  ${String(v.productName).slice(0, 34)}`);
}
if (mentoriaFaltando.length > 40) console.log(`  ... e mais ${mentoriaFaltando.length - 40}`);

const relatorio = "conferencia-historico.json";
writeFileSync(relatorio, JSON.stringify({
  em: new Date().toISOString(), api: API, totalApi: vendas.length, totalBanco: noBanco.size,
  linhas: linhas.map(({ faltando: f, ...resto }) => ({ ...resto, faltando: f.length })),
  mentoriaFaltando: mentoriaFaltando.map((v) => ({ platform: v.platform, orderId: v.orderId, status: v.status, createdAt: v.createdAt, grossCents: v.grossCents, productName: v.productName })),
}, null, 1));
console.log(`\nDetalhe em ${relatorio}`);

// --- importar só o que falta ------------------------------------------------
if (!IMPORTAR) {
  console.log("\nEnsaio: nada foi gravado. Para importar o que falta, repita com --importar.");
  process.exit(0);
}
if (!mentoriaFaltando.length) {
  console.log("\nNada de mentoria faltando: não há o que importar.");
  process.exit(0);
}
/* Importar o que falta e a varredura completa que ja existe - `importCakto` e
   `importTmb` sem janela, que e o que o botao "Importar" da Administracao
   dispara. Nao ha caminho mais curto de proposito: toda venda tem de entrar
   pelo `upsertSale`, que e onde moram a regra de escopo, a conversao de moeda
   e o aviso. Um atalho que gravasse direto na tabela furaria os tres.

   Este script nao tem sessao de admin (as contas de auditoria sao `member`),
   entao ele diz o que rodar em vez de fingir que rodou. */
console.log("");
console.log(mentoriaFaltando.length + " venda(s) de mentoria para importar.");
console.log("Importe pelo CRM: Administracao > Integracoes > Importar (Cakto e TMB),");
console.log("que e a rota /api/sync e passa pelo upsertSale como qualquer venda.");
console.log("Depois repita esta conferencia: o numero tem de ir a zero.");
