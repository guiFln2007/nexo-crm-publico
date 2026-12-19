// Passa para real as vendas que já estavam gravadas em moeda estrangeira.
//
// A conversão na entrada só vale para venda que chega depois dela: as nove
// vendas em dólar que já estavam no banco continuariam somando dólar como se
// fosse real. Este script é o acerto de uma vez — e é idempotente, porque só
// toca em linha que ainda tem `original_currency` vazio.
//
//   node scripts/converter-dolar.mjs           ensaio: mostra a conta, não grava
//   node scripts/converter-dolar.mjs --gravar  executa
//   node scripts/converter-dolar.mjs --gravar --local   no SQLite da máquina
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const GRAVAR = process.argv.includes("--gravar");
const LOCAL = process.argv.includes("--local");

const OLINDA = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)";

// Chama o wrangler pelo node, sem passar pelo shell. Com `shell: true` (que o
// `npx` pede no Windows) a consulta é quebrada nos espaços e nas vírgulas, e o
// wrangler recusa com "Unknown arguments: id,, order_id,".
//
// E o SQL vai por `--command`, não por `--file`: no remoto o `--file` faz
// upload do arquivo e devolve só o resumo da execução, sem as linhas.
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

function remoto(sql) {
  const saida = execFileSync(
    process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  // O wrangler às vezes imprime aviso antes do JSON.
  const inicio = saida.indexOf("[");
  return JSON.parse(saida.slice(inicio))[0].results;
}

/**
 * O banco local é lido direto pelo arquivo, e não pelo wrangler: fora do
 * `wrangler dev` não existe configuração na raiz declarando o D1, e o
 * `d1 execute --local` responde "Couldn't find a D1 DB with the name
 * 'nexo-crm'". O arquivo tem nome de hash, então a busca é pelo diretório.
 */
function abrirLocal() {
  const dir = join(".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject");
  const arquivo = readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
    .map((f) => ({ f, tam: statSync(join(dir, f)).size }))
    .sort((a, b) => b.tam - a.tam)[0];
  if (!arquivo) throw new Error(`Nenhum banco local em ${dir}.`);
  return new DatabaseSync(join(dir, arquivo.f));
}

const banco = LOCAL ? abrirLocal() : null;

function d1(sql) {
  if (!banco) return remoto(sql);
  // node:sqlite separa consulta de comando: `all` recusa UPDATE.
  if (/^\s*SELECT/i.test(sql)) return banco.prepare(sql).all();
  banco.exec(sql);
  return [];
}

const paraOlinda = (dia) => { const [a, m, d] = dia.split("-"); return `${m}-${d}-${a}`; };
const diaAnterior = (dia) => new Date(Date.parse(`${dia}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** PTAX de compra, recuando até achar dia útil com cotação publicada. */
async function cotacao(dia) {
  let alvo = dia;
  for (let i = 0; i <= 10; i++) {
    const r = await fetch(`${OLINDA}?@dataCotacao='${paraOlinda(alvo)}'&$format=json`);
    if (!r.ok) throw new Error(`Banco Central devolveu ${r.status} para ${alvo}.`);
    const j = await r.json();
    const taxa = Number(j.value?.[0]?.cotacaoCompra ?? 0);
    if (taxa > 0) return { taxa, dia: alvo };
    alvo = diaAnterior(alvo);
  }
  throw new Error(`Sem cotação publicada para ${dia} nem para os dez dias anteriores.`);
}

const real = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const pendentes = d1(
  `SELECT id, order_id, product_name, currency, gross_cents, discount_cents, fee_cents,
          partner_cents, net_cents, status, COALESCE(paid_at, created_at) AS quando
     FROM sales
    WHERE currency <> 'BRL' AND original_currency IS NULL
    ORDER BY quando`,
);

if (!pendentes.length) {
  console.log("Nada a converter: toda venda em moeda estrangeira já está em real.");
  process.exit(0);
}

console.log(`${pendentes.length} venda(s) para converter.\n`);
const comandos = [];
let somaAntes = 0, somaDepois = 0;

for (const v of pendentes) {
  const moeda = String(v.currency).toUpperCase();
  if (moeda !== "USD") { console.log(`  pulada  ${v.order_id}  moeda ${moeda} sem fonte oficial ligada`); continue; }

  const dia = String(v.quando).slice(0, 10);
  const c = await cotacao(dia);
  const r = (cents) => Math.round(Number(cents ?? 0) * c.taxa);

  const nota = c.dia === dia ? "" : `  (PTAX de ${c.dia}, dia da venda sem cotação)`;
  console.log(
    `  ${v.status.padEnd(10)} ${v.product_name.slice(0, 34).padEnd(34)} ` +
    `US$ ${(v.gross_cents / 100).toFixed(2).padStart(9)} -> ${real(r(v.gross_cents)).padStart(13)}` +
    `   x ${c.taxa}${nota}`,
  );
  if (v.status === "aprovada") { somaAntes += Number(v.gross_cents); somaDepois += r(v.gross_cents); }

  comandos.push(
    `UPDATE sales SET gross_cents=${r(v.gross_cents)}, discount_cents=${r(v.discount_cents)}, ` +
    `fee_cents=${r(v.fee_cents)}, partner_cents=${r(v.partner_cents)}, net_cents=${r(v.net_cents)}, ` +
    `currency='BRL', original_currency='${moeda}', original_gross_cents=${Number(v.gross_cents)}, ` +
    `original_net_cents=${Number(v.net_cents)}, fx_rate=${c.taxa}, fx_date='${c.dia}' ` +
    `WHERE id='${v.id}' AND original_currency IS NULL`,
  );
}

console.log(`\nAprovadas: US$ ${(somaAntes / 100).toFixed(2)} viram ${real(somaDepois)}.`);

if (!GRAVAR) {
  console.log("\nEnsaio. Para gravar: node scripts/converter-dolar.mjs --gravar");
  process.exit(0);
}

for (const sql of comandos) d1(sql);
console.log(`\n${comandos.length} venda(s) convertida(s) no banco ${LOCAL ? "local" : "remoto"}.`);

// Comprador guarda LTV somado: sem recalcular, o dólar antigo fica no lifetime.
const ids = d1(
  `SELECT DISTINCT buyer_id FROM sales WHERE original_currency IS NOT NULL AND buyer_id IS NOT NULL`,
).map((r) => r.buyer_id);
for (const id of ids) {
  d1(
    `UPDATE buyers SET lifetime_cents = COALESCE((SELECT SUM(gross_cents) FROM sales WHERE buyer_id='${id}' AND paid_at IS NOT NULL AND status='aprovada'),0) WHERE id='${id}'`,
  );
}
console.log(`LTV recalculado para ${ids.length} comprador(es).`);
