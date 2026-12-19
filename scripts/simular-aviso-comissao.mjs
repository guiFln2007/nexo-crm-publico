// Quem receberia o quê, na próxima venda de verdade.
//
// Lê o documento do CRM de PRODUÇÃO e a última venda aprovada, e imprime o
// aviso que cada pessoa da equipe receberia — com o nome, o papel, o valor e o
// texto exato que chega no celular e no card do canto da tela.
//
// NÃO GRAVA NADA e NÃO MANDA NADA. É leitura pura do banco, repartida pela
// mesma função que a tela de Desempenho usa.
//
// Serve para a conferência que importa antes de ligar isto para a equipe:
// **o número bate com o painel, e ninguém vê o valor de ninguém.**
//
//   node scripts/simular-aviso-comissao.mjs
//   node scripts/simular-aviso-comissao.mjs --venda=<order_id>
//   node scripts/simular-aviso-comissao.mjs --local
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const LOCAL = process.argv.includes("--local");
const PEDIDO = arg("venda", "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

function d1(sql) {
  const args = [WRANGLER, "d1", "execute", LOCAL ? "DB" : "nexo-crm", "--json"];
  if (LOCAL) args.push("--local", "--persist-to", join(".wrangler", "state"), "--config", join("dist", "server", "wrangler.json"));
  else args.push("--remote");
  args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}

/* O módulo é TypeScript e importa `./comissao`, que importa `./crm`. Em vez de
   reescrever a regra aqui — que seria uma SEGUNDA conta de comissão, e é
   exatamente o que este projeto não pode ter —, o esbuild empacota o módulo
   puro e o script importa o resultado. */
mkdirSync(".sites-runtime", { recursive: true });
const pacote = join(".sites-runtime", "comissao-texto.mjs");
await build({
  entryPoints: ["lib/comissao-texto.ts"],
  bundle: true, platform: "node", format: "esm", outfile: pacote,
});
const { avisosDaVenda } = await import("../" + pacote.replace(/\\/g, "/"));

const money = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// --- o documento e a venda -------------------------------------------------
const doc = d1("SELECT data FROM crm_workspaces WHERE id = 'main'")[0];
if (!doc?.data) { console.log("documento do CRM não encontrado."); process.exit(1); }
const state = JSON.parse(doc.data);

const filtro = PEDIDO ? `AND s.order_id = '${PEDIDO.replace(/'/g, "''")}'` : "";
const venda = d1(
  `SELECT s.id, s.order_id, s.product_name, s.net_cents, s.partner_cents, s.gross_cents,
          s.deal_id, s.paid_at, s.platform
     FROM sales s LEFT JOIN buyers b ON b.id = s.buyer_id
    WHERE s.status = 'aprovada' AND s.archived_at IS NULL AND s.paid_at IS NOT NULL
      AND (b.email IS NULL OR b.email NOT LIKE 'auditoria+%') ${filtro}
    ORDER BY s.paid_at DESC LIMIT 1`,
)[0];
if (!venda) { console.log("nenhuma venda aprovada encontrada."); process.exit(1); }

const caixa = Number(venda.net_cents ?? 0) + Number(venda.partner_cents ?? 0);
const alvo = {
  saleId: String(venda.id),
  operacaoCents: caixa,
  produto: venda.product_name || "Mentoria",
  dealId: venda.deal_id || null,
};

console.log(`\nVenda ${venda.order_id} · ${alvo.produto} · ${venda.platform}`);
console.log(`paga em ${venda.paid_at}`);
console.log(`bruto ${money(venda.gross_cents)} · CAIXA DA OPERAÇÃO ${money(caixa)} (net + partner)`);
console.log(venda.deal_id ? `card ${venda.deal_id}` : "sem card: o closer ainda não marcou WIN na mão");

const avisos = avisosDaVenda(state, alvo);
console.log(`\n${avisos.length} pessoa(s) receberiam aviso:\n`);
const col = (t, n) => String(t).padEnd(n).slice(0, n);
console.log(col("PESSOA", 20) + col("PAPEL", 9) + col("VALOR", 14) + "O QUE CHEGA NO CELULAR");
console.log("-".repeat(110));
for (const a of avisos.sort((x, y) => y.centavos - x.centavos)) {
  console.log(
    col(a.nome, 20) + col(a.papel, 9) + col(a.centavos ? money(a.centavos) : "—", 14)
    + `${a.titulo} / ${a.texto}`,
  );
}

// --- as duas garantias -----------------------------------------------------
const soma = avisos.reduce((n, a) => n + a.centavos, 0);
console.log("-".repeat(110));
console.log(soma === caixa
  ? `soma ${money(soma)} = caixa exato`
  : `ATENÇÃO: a soma deu ${money(soma)} e o caixa é ${money(caixa)}`);

/* A garantia que mais importa: o valor de uma pessoa não pode aparecer no
   aviso de outra. Conferida sobre o texto final, não sobre a intenção. */
const vazamentos = [];
for (const a of avisos) {
  for (const outro of avisos) {
    if (outro.email === a.email || !outro.centavos || outro.centavos === a.centavos) continue;
    if (`${a.titulo} ${a.texto}`.includes(money(outro.centavos))) {
      vazamentos.push(`${a.nome} vê ${money(outro.centavos)}, que é de ${outro.nome}`);
    }
  }
}
console.log(vazamentos.length
  ? `ATENÇÃO: ${vazamentos.join(" | ")}`
  : "ninguém vê o valor de ninguém");

const jaAvisado = d1(`SELECT email, papel, centavos FROM sale_commissions WHERE sale_id = '${alvo.saleId}'`);
console.log(jaAvisado.length
  ? `\njá avisado: ${jaAvisado.map((r) => `${r.email} ${money(r.centavos)}`).join(", ")}`
  : "\nnada avisado ainda desta venda (nenhuma linha em sale_commissions).");
console.log("\nNada foi gravado nem enviado.");
