// Manda para a lixeira os cards que a importação criou sozinha.
//
// Até 20/11/2026 a venda que chegava da TMB ou da Cakto abria um card já em
// WIN. Eram 116 cards sem SDR e sem closer que ninguém pediu e ninguém
// trabalhou — e um deles, o do Diego Fucs, pulou para Call feita no instante
// em que a venda caiu, mostrando ao closer um fechamento que ele não tinha
// registrado.
//
// Lixeira, e não apagar: é reversível, sai do quadro, das buscas, das métricas
// e do rodízio, e continua no documento. A VENDA não é tocada — ela fica em
// Vendas e em Compradores, que é onde ela sempre deveria ter estado.
//
//   node scripts/lixeira-cards-automaticos.mjs           ensaio
//   node scripts/lixeira-cards-automaticos.mjs --gravar  executa
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const GRAVAR = process.argv.includes("--gravar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const MOTIVO = "importacao-automatica";

function d1(sql, porArquivo = false) {
  const args = [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json"];
  if (porArquivo) {
    const arquivo = join(".sites-runtime", "lixeira.sql");
    writeFileSync(arquivo, sql, "utf8");
    args.push("--file", arquivo);
  } else args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const linha = d1("SELECT data, revision FROM crm_workspaces WHERE id = 'main'").results[0];
const estado = JSON.parse(linha.data);
const revisao = Number(linha.revision);

// O card criado pela importação carrega o pedido da plataforma em `fields`.
// É a marca que o distingue de um card que alguém cadastrou.
const alvos = [];
estado.deals.forEach((d, i) => {
  if (d.deletedAt) return;
  if (!d.fields || !d.fields.pedido) return;
  const c = estado.contacts.find((x) => x.id === d.contactId);
  alvos.push({ i, nome: (c && c.name) || "sem contato", stage: d.stage, pedido: d.fields.pedido, plataforma: d.fields.plataforma });
});

if (!alvos.length) { console.log("Nenhum card automático fora da lixeira."); process.exit(0); }

const porEtapa = {};
for (const a of alvos) porEtapa[a.stage] = (porEtapa[a.stage] || 0) + 1;
console.log(`${alvos.length} card(s) criados pela importação vão para a lixeira.`);
console.log(`Por etapa: ${Object.entries(porEtapa).map(([k, v]) => `${k} ${v}`).join(", ")}\n`);
for (const a of alvos.slice(0, 10)) console.log(`  ${a.nome.slice(0, 32).padEnd(34)} ${a.stage.padEnd(10)} ${a.plataforma} ${a.pedido}`);
if (alvos.length > 10) console.log(`  … e mais ${alvos.length - 10}`);

const vendasVinculadas = estado.sales.filter((s) => alvos.some((a) => estado.deals[a.i].id === s.dealId)).length;
console.log(`\n${vendasVinculadas} venda(s) do documento estavam penduradas nesses cards; elas continuam em Vendas e Compradores.`);

if (!GRAVAR) { console.log("\nEnsaio. Para gravar: node scripts/lixeira-cards-automaticos.mjs --gravar"); process.exit(0); }

const agora = new Date().toISOString();
const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

// `json_set` por índice, e não o documento inteiro: meio megabyte num
// statement é recusado pelo SQLite com SQLITE_TOOBIG. E em lotes, porque o
// SQLite tem teto de argumentos por função.
const LOTE = 20;
const partes = [];
for (let k = 0; k < alvos.length; k += LOTE) {
  const pares = alvos.slice(k, k + LOTE).flatMap((a) => [
    `'$.deals[${a.i}].deletedAt', ${aspas(agora)}`,
    `'$.deals[${a.i}].deletedBy', ${aspas(MOTIVO)}`,
  ]);
  partes.push(`UPDATE crm_workspaces SET data = json_set(data, ${pares.join(", ")}) WHERE id = 'main';`);
}
// A revisão sobe uma vez só, no fim, e confere que ninguém salvou no meio.
partes.push(
  `UPDATE crm_workspaces SET revision = revision + 1, updated_at = ${aspas(agora)} WHERE id = 'main' AND revision = ${revisao};`,
);

const r = d1(partes.join("\n"), true);
if (r.meta.changes < 1) throw new Error("o documento mudou durante a rodada. Rode de novo.");
console.log(`\n${alvos.length} card(s) na lixeira. Revisão ${revisao} -> ${revisao + 1}.`);
console.log("Para desfazer, restaure pela tela Lixeira ou troque deletedAt por null nesses índices.");
