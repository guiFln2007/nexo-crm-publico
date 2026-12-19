// Quanto tempo a venda leva da plataforma até o painel e até o push.
//
// Três instantes, todos já gravados:
//
//   paid_at     quando a plataforma diz que o dinheiro entrou
//   synced_at   quando ESTA linha foi escrita no CRM (upsertSale)
//   avisado_em  quando o push saiu (sale_commissions, gravado no mesmo request)
//
// O que interessa é `paid_at -> synced_at`: é aí que mora a espera. Depois
// disso tudo acontece no mesmo request, e a diferença é de milissegundos.
//
//   node scripts/latencia-venda.mjs
//   node scripts/latencia-venda.mjs --dias=30
import { execFileSync } from "node:child_process";

const DIAS = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7) ?? 7);
const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString();

const d1 = (sql) => JSON.parse(execFileSync(process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }))[0]?.results ?? [];

const linhas = d1(
  `SELECT s.platform, s.line, s.source, s.paid_at, s.synced_at, s.created_at,
          MIN(c.avisado_em) AS avisado_em
     FROM sales s
     LEFT JOIN sale_commissions c ON c.sale_id = s.id
    WHERE s.status = 'aprovada' AND s.paid_at IS NOT NULL AND s.paid_at >= '${desde}'
    GROUP BY s.id
    ORDER BY s.paid_at`,
);

const seg = (a, b) => {
  const x = Date.parse(a), y = Date.parse(b);
  return Number.isFinite(x) && Number.isFinite(y) ? (y - x) / 1000 : null;
};
const fmt = (s) => {
  if (s === null) return "-";
  if (s < 90) return `${s.toFixed(0)}s`;
  if (s < 5400) return `${(s / 60).toFixed(1)}min`;
  return `${(s / 3600).toFixed(1)}h`;
};
const mediana = (v) => {
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};
const p = (v, q) => {
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.floor(q * o.length))];
};

console.log(`LATÊNCIA DA VENDA — últimos ${DIAS} dias (desde ${desde.slice(0, 16)}Z)`);
console.log(`vendas aprovadas com data de pagamento: ${linhas.length}`);
console.log("");

const porPlataforma = new Map();
for (const l of linhas) {
  const chave = l.source === "manual" ? "manual" : l.platform;
  if (!porPlataforma.has(chave)) porPlataforma.set(chave, []);
  porPlataforma.get(chave).push(l);
}

for (const [plat, v] of [...porPlataforma].sort((a, b) => b[1].length - a[1].length)) {
  /* Atraso negativo é relógio da plataforma adiantado, não viagem no tempo.
     Entra como zero para não puxar a mediana para baixo. */
  const ateOPainel = v.map((l) => seg(l.paid_at, l.synced_at)).filter((x) => x !== null).map((x) => Math.max(0, x));
  const comPush = v.filter((l) => l.avisado_em);
  const ateOPush = comPush.map((l) => seg(l.paid_at, l.avisado_em)).filter((x) => x !== null).map((x) => Math.max(0, x));
  const doPainelAoPush = comPush.map((l) => seg(l.synced_at, l.avisado_em)).filter((x) => x !== null);

  console.log(`${plat.toUpperCase()}  (${v.length} vendas, ${comPush.length} com push)`);
  console.log(`  pagamento -> painel   mediana ${fmt(mediana(ateOPainel))} · p90 ${fmt(p(ateOPainel, 0.9))} · pior ${fmt(Math.max(...ateOPainel, 0))}`);
  if (ateOPush.length) {
    console.log(`  pagamento -> push     mediana ${fmt(mediana(ateOPush))} · pior ${fmt(Math.max(...ateOPush))}`);
    console.log(`  painel -> push        mediana ${fmt(mediana(doPainelAoPush))} (mesmo request)`);
  }
  // Os três piores, para saber se é cauda ou regra.
  const piores = v.map((l) => ({ q: Math.max(0, seg(l.paid_at, l.synced_at) ?? 0), quando: l.paid_at, linha: l.line }))
    .sort((a, b) => b.q - a.q).slice(0, 3);
  console.log(`  piores: ${piores.map((x) => `${fmt(x.q)} (${x.linha}, ${x.quando.slice(5, 16).replace("T", " ")})`).join(" · ")}`);
  console.log("");
}
