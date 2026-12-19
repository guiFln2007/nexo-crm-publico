// Devolve a OUTROS os dois produtos que a primeira versão da promoção
// automática levou para MENTORIA pelo NOME (e não pelo preço).
//
// O que entrou errado com eles: 23 pedidos recusados/cancelados e duas vendas
// aprovadas de NOVEMBRO DE 2025 ("Ascensão Mentoria", R$ 900,00 líquido) — nada
// disso é da operação de hoje. A regra foi corrigida para olhar só o preço de
// tabela quando o nome não sabe de quem é o produto.
//
// A linha volta sem marcar `classified_by`: assim a limpeza de escopo apaga as
// vendas deles (é o caminho desenhado para isso) e a regra da VENDA continua
// valendo — se um dia "Mentoria - AdsBorba 2" vender R$ 6.000 de verdade, o
// dinheiro entra.
//
//   node scripts/_devolver-outros.mjs            ensaio
//   node scripts/_devolver-outros.mjs --aplicar
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const APLICAR = process.argv.includes("--aplicar");
const IDS = ["c8fa3f5e-a9af-4025-99ae-6821ad7310b9", "8393fff3-a194-408a-a7d5-8bfbb19d6499"];
const lista = IDS.map((x) => `'${x}'`).join(",");

function d1(sql) {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const antes = d1(`SELECT p.name, p.line, p.classified_by,
  (SELECT COUNT(*) FROM sales s WHERE s.product_external_id = p.external_id) AS vendas
  FROM products p WHERE p.external_id IN (${lista})`).results;
for (const r of antes) console.log(`${r.line.padEnd(10)} ${String(r.vendas).padStart(3)} venda(s)  ${r.name}  (classificado por ${r.classified_by ?? "ninguém"})`);

if (!APLICAR) { console.log("\nEnsaio. Rode com --aplicar."); process.exit(0); }

const r = d1(`UPDATE products SET line = 'OUTROS', classified_by = NULL WHERE external_id IN (${lista})`);
console.log(`\n${r.meta.changes} produto(s) de volta para OUTROS.`);
console.log("Agora rode a sincronização de produtos (ela apaga as vendas fora de escopo):");
console.log("  node scripts/_puxar-tudo.mjs");
