// Unifica os dois ids de uma pessoa que nasceu duas vezes no CRM.
//
// O PROBLEMA. Quem foi cadastrado pelo formulário "Adicionar pessoa" ganhou
// DOIS ids: a conta (`users.id`, que o login usa) e o cadastro no documento
// (`members[].id`, que a agenda, os cards e a comissão usam). A rota criava a
// conta com um uuid e, em seguida, chamava `member.save` sem id — e
// `member.save` sorteia outro. Hoje o CRM só não quebra porque `atorDoPedido`
// casa as duas pontas PELO E-MAIL; tirar o e-mail da ficha, ou cadastrar o
// mesmo e-mail duas vezes, separa a pessoa em duas: uma com a agenda e as
// vendas, outra com o acesso.
//
// A DIREÇÃO. Fica o id da CONTA e todo o resto é repontado para ele. Assim
// nenhuma sessão cai, nenhum convite vence e nenhum aparelho de push é
// desassinado — essas três tabelas já guardam o id da conta.
//
// O DOCUMENTO não é reescrito daqui: ele tem meio megabyte, e `wrangler d1
// execute` não aguenta isso nem por `--command` (o Windows recusa com
// ENAMETOOLONG) nem por `--file` (SQLITE_TOOBIG). A troca é feita DENTRO do
// banco, com `replace()` sobre a coluna. De quebra isso elimina a corrida: a
// substituição vale sobre o que estiver gravado no instante da escrita, então
// nenhuma gravação da equipe no meio do caminho é perdida — ela é incluída.
// O uuid é único no documento inteiro, então troca de texto é troca de
// referência; não existe "id parecido".
//
//   node scripts/unificar-ids.mjs                  backup + inventário + ensaio
//   node scripts/unificar-ids.mjs --aplicar        executa, numa transação só
//   node scripts/unificar-ids.mjs --pessoa=<e-mail>,<e-mail>
//   node scripts/unificar-ids.mjs --todos          toda pessoa com id duplicado
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const APLICAR = process.argv.includes("--aplicar");
const TODOS = process.argv.includes("--todos");
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };

/* Sem `--pessoa` e sem `--todos`, o alvo são os SÊNIORES — que é a tarefa que
   originou isto. A marca de sênior sai da ficha, no documento; e-mail de
   ninguém fica escrito aqui, que é o que mantém este arquivo fora da varredura
   de dado pessoal. */
const PEDIDOS = arg("pessoa", "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

/* Sem `shell: true`: com ele a consulta é quebrada nos espaços e nas vírgulas
   e o wrangler recusa com "Unknown arguments". */
function d1(sql) {
  const saida = execFileSync(
    process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 },
  );
  const inicio = saida.indexOf("[");
  if (inicio < 0) throw new Error(`wrangler não devolveu JSON:\n${saida.slice(0, 500)}`);
  return JSON.parse(saida.slice(inicio));
}
const linhas = (sql) => d1(sql)[0].results;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ---------------------------------------------------------------------------
// Onde um id de pessoa pode estar
// ---------------------------------------------------------------------------
/* Cada linha é uma coluna que guarda id de pessoa. `conta: true` quer dizer
   "esta coluna fala o id da CONTA" — é o que já está certo e o que explica por
   que a sessão não cai. As outras falam o id do CADASTRO (`actor.id`), que é o
   que vai ser repontado. */
const COLUNAS = [
  { tabela: "agenda_regras", coluna: "member_id", unico: ["dia", "inicio", "fim"] },
  { tabela: "agenda_excecoes", coluna: "member_id", unico: ["data", "tipo", "inicio", "fim"] },
  { tabela: "agenda_historico", coluna: "member_id" },
  { tabela: "agenda_historico", coluna: "ator_id" },
  { tabela: "agenda_historico", coluna: "desfeito_por" },
  { tabela: "member_avatars", coluna: "member_id", pk: true },
  { tabela: "products", coluna: "classified_by" },
  { tabela: "audit_log", coluna: "user_id", conta: true },
  { tabela: "sessions", coluna: "user_id", conta: true },
  { tabela: "invites", coluna: "user_id", conta: true },
  { tabela: "push_subscriptions", coluna: "user_id", conta: true },
];

/** Conta, num JSON, onde cada id aparece — com o índice do array colapsado. */
function ondeAparece(valor, alvos, caminho = "$", conta = new Map()) {
  if (typeof valor === "string") {
    for (const alvo of alvos) if (valor === alvo) {
      const chave = `${alvo}|${caminho}`;
      conta.set(chave, (conta.get(chave) ?? 0) + 1);
    }
  } else if (Array.isArray(valor)) {
    for (const v of valor) ondeAparece(v, alvos, `${caminho}[]`, conta);
  } else if (valor && typeof valor === "object") {
    for (const [k, v] of Object.entries(valor)) ondeAparece(v, alvos, `${caminho}.${k}`, conta);
  }
  return conta;
}

// ---------------------------------------------------------------------------
// Quem está duplicado
// ---------------------------------------------------------------------------
const contas = linhas("SELECT id, email, name, role, active, last_login_at FROM users ORDER BY created_at");
const docs = linhas("SELECT id, owner_id, revision, data FROM crm_workspaces ORDER BY id");
const principal = docs.find((d) => d.id === "main");
if (!principal) throw new Error("não achei o documento 'main'.");
const estado = JSON.parse(principal.data);

const pares = [];
for (const conta of contas) {
  const membro = (estado.members ?? []).find((m) => (m.email || "").toLowerCase() === conta.email.toLowerCase());
  if (!membro || membro.id === conta.id) continue;
  pares.push({ email: conta.email, nome: membro.name, manter: conta.id, descartar: membro.id, conta, membro });
}

console.log(`\nIds duplicados no CRM: ${pares.length}`);
for (const p of pares) console.log(`  ${p.nome.padEnd(16)} ${p.email.padEnd(32)} conta ${p.manter}  cadastro ${p.descartar}`);

const querAlvo = (p) => TODOS || (PEDIDOS.length ? PEDIDOS.includes(p.email.toLowerCase()) : !!p.membro.senior);
const alvos = pares.filter(querAlvo);
const fora = pares.filter((p) => !querAlvo(p));
if (!alvos.length) { console.log("\nNada a fazer para o alvo pedido."); process.exit(0); }
console.log(`\nAlvo desta rodada: ${alvos.map((p) => p.nome).join(", ")}`);
if (fora.length) console.log(`Fica de fora (mesmo defeito, não pedido): ${fora.map((p) => `${p.nome} <${p.email}>`).join(", ")}`);

/* A trava que impede o pior caso: se o id da conta JÁ existir no documento,
   trocar criaria duas linhas de membro com o mesmo id e a pessoa viraria
   fantasma. Nessa situação a unificação não é troca de id, é fusão de ficha —
   e isso não se faz sem olhar. */
for (const p of alvos) {
  if ((estado.members ?? []).some((m) => m.id === p.manter)) {
    throw new Error(`${p.nome}: o id da conta (${p.manter}) JÁ é um membro do documento. Isto não é troca de id, é fusão de duas fichas — pare e confira à mão.`);
  }
}

// ---------------------------------------------------------------------------
// Inventário
// ---------------------------------------------------------------------------
const todosIds = alvos.flatMap((p) => [p.manter, p.descartar]);
const lista = todosIds.map(q).join(",");

const inventario = [];
for (const c of COLUNAS) {
  const rs = linhas(`SELECT ${c.coluna} AS v, COUNT(*) AS n FROM ${c.tabela} WHERE ${c.coluna} IN (${lista}) GROUP BY 1`);
  for (const r of rs) inventario.push({ ...c, id: r.v, n: Number(r.n) });
}

const noDocumento = new Map();
for (const d of docs) {
  const conta = ondeAparece(JSON.parse(d.data), todosIds);
  for (const [chave, n] of conta) noDocumento.set(`${d.id}|${chave}`, n);
}

console.log("\n--- O que referencia cada id ---");
for (const p of alvos) {
  console.log(`\n${p.nome}  (fica ${p.manter}, sai ${p.descartar})`);
  for (const lado of [["cadastro (sai)", p.descartar], ["conta (fica)", p.manter]]) {
    const [rotulo, id] = lado;
    const sql = inventario.filter((i) => i.id === id);
    const doc = [...noDocumento].filter(([k]) => k.includes(id));
    const total = sql.reduce((a, i) => a + i.n, 0) + doc.reduce((a, [, n]) => a + n, 0);
    console.log(`  ${rotulo}: ${total} referência(s)`);
    for (const i of sql) console.log(`     ${i.tabela}.${i.coluna}${i.conta ? " (id de conta)" : ""}: ${i.n}`);
    for (const [k, n] of doc) {
      const [workspace, , caminho] = [k.split("|")[0], k.split("|")[1], k.split("|")[2]];
      console.log(`     documento ${workspace} ${caminho}: ${n}`);
    }
    if (!total) console.log("     (nenhuma)");
  }
}

// ---------------------------------------------------------------------------
// Backup — fora do git (backups/ está no .gitignore)
// ---------------------------------------------------------------------------
const selo = new Date().toISOString().replace(/[:.]/g, "-");
const pasta = join("backups", `unificar-ids-${selo}`);
mkdirSync(pasta, { recursive: true });
const gravar = (nome, dado) => { writeFileSync(join(pasta, nome), JSON.stringify(dado, null, 2), "utf8"); return nome; };

const salvos = [gravar("users.json", contas), gravar("pares.json", alvos.map(({ conta, membro, ...r }) => ({ ...r, conta, membro })))];
for (const d of docs) salvos.push(gravar(`workspace-${d.id.replace(/[^a-z0-9]+/gi, "_")}.json`, d));
for (const c of [...new Set(COLUNAS.map((x) => x.tabela))]) {
  const cols = COLUNAS.filter((x) => x.tabela === c).map((x) => x.coluna);
  const onde = cols.map((col) => `${col} IN (${lista})`).join(" OR ");
  const rs = linhas(`SELECT * FROM ${c} WHERE ${onde}`);
  if (rs.length) salvos.push(gravar(`${c}.json`, rs));
}
console.log(`\nBackup em ${pasta} (${salvos.length} arquivo(s)): ${salvos.join(", ")}`);

// ---------------------------------------------------------------------------
// O que vai ser executado
// ---------------------------------------------------------------------------
const comandos = [];

/* O documento primeiro. Um `replace()` encadeado por par, numa UPDATE só por
   workspace, com a revisão subindo — é a subida da revisão que faz a aba que
   está aberta baixar o documento novo na próxima passada de 30 s, em vez de
   seguir com os ids velhos na memória. */
for (const d of docs) {
  const parsNoDoc = alvos.filter((p) => [...noDocumento].some(([k]) => k.startsWith(`${d.id}|${p.descartar}|`)));
  if (!parsNoDoc.length) continue;
  let expr = "data";
  for (const p of parsNoDoc) expr = `replace(${expr}, ${q(p.descartar)}, ${q(p.manter)})`;
  comandos.push(`UPDATE crm_workspaces SET data = ${expr}, revision = revision + 1, updated_at = ${q(new Date().toISOString())} WHERE id = ${q(d.id)}`);
}

for (const p of alvos) {
  for (const c of COLUNAS) {
    if (!inventario.some((i) => i.tabela === c.tabela && i.coluna === c.coluna && i.id === p.descartar)) continue;
    /* Antes de repontar, tirar o que viraria linha repetida. Sem isto a
       pessoa ficaria com a mesma faixa de agenda duas vezes — ou, no avatar,
       o UPDATE bateria na chave primária e a transação inteira voltaria. */
    if (c.pk) {
      comandos.push(`DELETE FROM ${c.tabela} WHERE ${c.coluna} = ${q(p.descartar)} AND EXISTS (SELECT 1 FROM ${c.tabela} b WHERE b.${c.coluna} = ${q(p.manter)})`);
    } else if (c.unico) {
      const iguais = c.unico.map((col) => `b.${col} IS a.${col}`).join(" AND ");
      comandos.push(`DELETE FROM ${c.tabela} WHERE rowid IN (SELECT a.rowid FROM ${c.tabela} a JOIN ${c.tabela} b ON ${iguais} WHERE a.${c.coluna} = ${q(p.descartar)} AND b.${c.coluna} = ${q(p.manter)})`);
    }
    comandos.push(`UPDATE ${c.tabela} SET ${c.coluna} = ${q(p.manter)} WHERE ${c.coluna} = ${q(p.descartar)}`);
  }
  /* O nome da conta acompanha o cadastro. A tabela `users` guardava "Carvalho"
     onde a equipe lê "SDR Sênior": unificar a pessoa e deixar dois nomes
     seria trocar um sintoma por outro. */
  if (p.conta.name !== p.membro.name) {
    comandos.push(`UPDATE users SET name = ${q(p.membro.name)}, updated_at = ${q(new Date().toISOString())} WHERE id = ${q(p.manter)}`);
  }
}

console.log(`\n--- ${APLICAR ? "Executando" : "Ensaio"}: ${comandos.length} comando(s) ---`);
for (const c of comandos) console.log(`  ${c.length > 200 ? c.slice(0, 200) + " …" : c}`);

/** Retrato das contagens que têm de bater depois. */
function retrato() {
  const r = { revisao: {}, membros: {}, tabelas: {} };
  for (const d of linhas("SELECT id, revision FROM crm_workspaces")) r.revisao[d.id] = Number(d.revision);
  const [{ m }] = linhas("SELECT json_extract(data,'$.members') AS m FROM crm_workspaces WHERE id = 'main'");
  for (const x of JSON.parse(m)) r.membros[x.email || x.id] = x.id;
  for (const c of COLUNAS) {
    const rs = linhas(`SELECT ${c.coluna} AS v, COUNT(*) AS n FROM ${c.tabela} WHERE ${c.coluna} IN (${lista}) GROUP BY 1`);
    for (const x of rs) r.tabelas[`${c.tabela}.${c.coluna}=${x.v}`] = Number(x.n);
  }
  const [{ n: cards }] = linhas(`SELECT json_array_length(data,'$.deals') AS n FROM crm_workspaces WHERE id = 'main'`);
  const [{ n: calls }] = linhas(`SELECT json_array_length(data,'$.meetings') AS n FROM crm_workspaces WHERE id = 'main'`);
  r.cards = Number(cards); r.calls = Number(calls);
  return r;
}

const antes = retrato();
gravar("retrato-antes.json", antes);

if (!APLICAR) {
  console.log("\n--- Antes / depois (ensaio, nada gravado) ---");
  for (const p of alvos) {
    const sai = inventario.filter((i) => i.id === p.descartar);
    const doc = [...noDocumento].filter(([k]) => k.split("|")[1] === p.descartar).reduce((a, [, n]) => a + n, 0);
    console.log(`  ${p.nome}:`);
    console.log(`     antes  cadastro ${p.descartar} com ${doc} referência(s) no documento e ${sai.reduce((a, i) => a + i.n, 0)} em tabela`);
    console.log(`     depois tudo em ${p.manter}; o id ${p.descartar} deixa de existir no CRM`);
    console.log(`     sessões: intactas (ficam no id da conta, que é o que fica)`);
  }
  console.log("\nEnsaio. Para gravar: node scripts/unificar-ids.mjs --aplicar");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Aplicar — tudo ou nada
// ---------------------------------------------------------------------------
/* Vários comandos num `--command` só: o wrangler manda isso como UM batch do
   D1, que é uma transação — ou tudo entra, ou nada entra. Separar em chamadas
   deixaria a pessoa com metade do histórico num id e metade no outro. */
const resposta = d1(comandos.join(";\n"));
const escritas = resposta.reduce((a, r) => a + Number(r.meta?.changes ?? 0), 0);
console.log(`\naplicado: ${resposta.length} comando(s), ${escritas} linha(s) escrita(s)`);

const depois = retrato();
gravar("retrato-depois.json", depois);

console.log("\n--- Conferência ---");
let falhou = false;
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhou = true; };

for (const p of alvos) {
  if (depois.membros[p.email] === p.manter) ok(`${p.nome}: o cadastro no documento agora é o id da conta`);
  else falha(`${p.nome}: o cadastro ficou ${depois.membros[p.email]}, esperava ${p.manter}`);
  const sobrou = Object.entries(depois.tabelas).filter(([k]) => k.endsWith(`=${p.descartar}`));
  if (sobrou.length) falha(`${p.nome}: ainda há linha no id velho — ${sobrou.map(([k, n]) => `${k} (${n})`).join(", ")}`);
  else ok(`${p.nome}: nenhuma tabela aponta mais para o id velho`);
}
if (depois.cards === antes.cards) ok(`cards: ${depois.cards}, igual a antes`);
else falha(`cards foram de ${antes.cards} para ${depois.cards}`);
if (depois.calls === antes.calls) ok(`calls: ${depois.calls}, igual a antes`);
else falha(`calls foram de ${antes.calls} para ${depois.calls}`);

for (const c of COLUNAS) {
  const soma = (r) => Object.entries(r.tabelas).filter(([k]) => k.startsWith(`${c.tabela}.${c.coluna}=`)).reduce((a, [, n]) => a + n, 0);
  if (soma(antes) === soma(depois)) { if (soma(antes)) ok(`${c.tabela}.${c.coluna}: ${soma(depois)} linha(s), nada perdido`); }
  else falha(`${c.tabela}.${c.coluna} foi de ${soma(antes)} para ${soma(depois)} linha(s)`);
}

console.log(`\nretratos em ${pasta}/retrato-antes.json e retrato-depois.json`);
if (falhou) { console.log("\nTEM FALHA acima. O backup desta rodada está em " + pasta); process.exitCode = 1; }
else console.log("\nUnificado. Nenhuma sessão foi encerrada.");
