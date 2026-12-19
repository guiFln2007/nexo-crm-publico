// Traz uma CÓPIA dos dados de produção para o banco da máquina.
//
//   node scripts/copiar-producao-local.mjs            mostra o que vai fazer
//   node scripts/copiar-producao-local.mjs --sim      copia
//   node scripts/copiar-producao-local.mjs --ficticio volta para o banco de exemplo
//
// Para quê: testar mudança contra a realidade — os números do dashboard, a
// comissão do mês, a agenda cheia — em vez de contra 24 leads inventados.
//
// NADA AQUI ESCREVE EM PRODUÇÃO. A única coisa que ele faz lá é
// `wrangler d1 export`, que é leitura. Toda escrita acontece no SQLite de
// `.wrangler/state-real`, que é um arquivo desta máquina.
//
// E a cópia NÃO É O BANCO. O localhost não fala com o D1 ao vivo: ele fala com
// um arquivo local, e mexer nele não chega em produção — que é exatamente o
// ponto de ter uma cópia em vez de apontar o local para lá.
//
// ------------------------------------------------------------------ o perigo
//
// Copiar produção traz junto o que ninguém quer numa máquina de teste: o HASH
// DE SENHA de cada pessoa do time, os tokens de sessão abertos, os convites
// que ainda valem e os endpoints de push dos celulares. Por isso a cópia tem
// uma segunda metade obrigatória, a HIGIENIZAÇÃO — e ela não é opcional nem
// tem bandeira para pular:
//
//   - senha de toda conta real é ZERADA no local (o CRM recusa login sem
//     `password_hash`, então nenhuma conta do time entra aqui);
//   - sessões, convites e assinaturas de push são APAGADOS;
//   - a fila de e-mail e a de liberação da mentoria são esvaziadas, para não
//     existir nem a possibilidade de um item pendente ser processado;
//   - e o acesso da máquina (`dev@nexo.local`) é recriado como admin.
//
// O que SOBRA é o que interessa: lead, venda, call, agenda, comissão, número.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createInterface } from "node:readline/promises";
import { join } from "node:path";

const APLICAR = process.argv.includes("--sim");
const FICTICIO = process.argv.includes("--ficticio");
const STATE = ".wrangler/state-real";
const STATE_FICTICIO = ".wrangler/state-socio";
const CONFIG = "dist/server/wrangler.socio.json";
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const DUMP = join("work", "producao.sql");
const EMAIL_DEV = "dev@nexo.local";

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const cita = (v) => (v === null || v === undefined ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Leitura em PRODUÇÃO. Só SELECT passa por aqui, e com pausa entre chamadas. */
async function prod(sql) {
  /* O D1 responde "overloaded" quando várias consultas pesadas caem na mesma
     janela de 10 segundos — foi o que derrubou o CRM em 20/11 e o que
     interrompeu uma limpeza em 08/12. Uma pausa antes de cada ida é mais
     barata que uma rodada perdida. */
  await dormir(2500);
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 1 << 28 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

/** Escrita e leitura no banco LOCAL, pelo wrangler. */
function local(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "DB", "--local",
    "--persist-to", STATE, "--config", CONFIG, "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 1 << 28 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

/**
 * Importa o dump DIRETO no SQLite do miniflare.
 *
 * `wrangler d1 execute --local --file` com os 8,5 MB do dump completo
 * terminou com código 0 e NENHUMA tabela criada — falha silenciosa, que é a
 * pior: o script seguiu para a higienização e só quebrou lá, com "no such
 * table". O arquivo que o miniflare usa é um SQLite comum, e `executescript`
 * engole o dump inteiro de uma vez.
 *
 * O nome do arquivo é um hash do id do banco. Em vez de recalculá-lo, o
 * diretório é procurado: é um `.sqlite` só, e `metadata.sqlite` fica de fora.
 */
function importarDump(caminhoDoDump) {
  // Uma chamada boba cria a pasta e o arquivo do banco.
  local("SELECT 1");
  const pasta = join(STATE, "v3", "d1", "miniflare-D1DatabaseObject");
  const arquivo = readdirSync(pasta).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite");
  if (!arquivo) throw new Error(`não achei o SQLite do miniflare em ${pasta}`);
  const banco = join(pasta, arquivo);
  const db = new DatabaseSync(banco);
  try {
    /* `foreign_keys=OFF`, e não o `defer_foreign_keys` que o próprio dump
       pede. O export sai TABELA POR TABELA em ordem alfabética, e
       `buyer_identities` declara `REFERENCES buyers(id)` 3.000 linhas antes
       de `CREATE TABLE buyers` existir — com a checagem ligada isso morre com
       "no such table: main.buyers" no meio da importação. Adiar não resolve:
       o que falta não é a linha, é a tabela. */
    db.exec("PRAGMA foreign_keys=OFF");
    db.exec(readFileSync(caminhoDoDump, "utf8"));
    /* A integridade é conferida DEPOIS, com tudo no lugar: desligar a checagem
       para importar não pode virar importar lixo em silêncio. */
    const quebradas = db.prepare("PRAGMA foreign_key_check").all();
    if (quebradas.length) throw new Error(`${quebradas.length} referência(s) quebrada(s) depois da importação`);
  } finally { db.close(); }
  return banco;
}

// ===========================================================================
// voltar para o banco fictício
// ===========================================================================
if (FICTICIO) {
  if (!existsSync(STATE_FICTICIO)) {
    console.log(`o banco fictício não existe em ${STATE_FICTICIO}.`);
    console.log("recrie com as migrações + `node work/semear-local.bundle.mjs`.");
    process.exit(1);
  }
  writeFileSync(join("work", "banco-escolhido.txt"), STATE_FICTICIO, "utf8");
  console.log(`Banco escolhido: ${STATE_FICTICIO} (dados de exemplo).`);
  console.log("Reinicie o servidor: powershell -File work\\subir-servidor.ps1");
  process.exit(0);
}

// ===========================================================================
// o que vai ser copiado
// ===========================================================================
console.log(APLICAR ? "COPIANDO produção para a máquina\n" : "ENSAIO — nada será copiado\n");

console.log("Produção (leitura, com pausa entre as consultas):");
const resumo = await prod(`SELECT
  (SELECT COUNT(*) FROM users) AS contas,
  (SELECT COUNT(*) FROM sales) AS vendas,
  (SELECT COUNT(*) FROM buyers) AS compradores,
  (SELECT COUNT(*) FROM agenda_regras) AS regras,
  (SELECT COUNT(*) FROM sessions) AS sessoes,
  (SELECT COUNT(*) FROM invites) AS convites,
  (SELECT COUNT(*) FROM push_subscriptions) AS aparelhos,
  (SELECT revision FROM crm_workspaces WHERE id='main') AS revisao,
  (SELECT length(data) FROM crm_workspaces WHERE id='main') AS documento`);
const p = resumo[0];
console.log(`  ${p.contas} contas · ${p.vendas} vendas · ${p.compradores} compradores · ${p.regras} regras de agenda`);
console.log(`  documento do CRM: ${(p.documento / 1024).toFixed(0)} KB, revisão ${p.revisao}`);
console.log(`\n  e o que NÃO vai sobreviver à cópia: ${p.sessoes} sessão(ões), ${p.convites} convite(s), ${p.aparelhos} aparelho(s) de push`);
console.log(`  (mais o hash de senha das ${p.contas} contas, que é zerado no local)`);

if (!APLICAR) {
  console.log("\nO que acontece com `--sim`:");
  console.log(`  1. wrangler d1 export (LEITURA) -> ${DUMP}`);
  console.log(`  2. ${STATE} é recriado do zero e recebe o dump`);
  console.log("  3. HIGIENIZAÇÃO: senhas zeradas, sessões/convites/push apagados, filas esvaziadas");
  console.log(`  4. ${EMAIL_DEV} recriado como admin, com o botão de um clique`);
  console.log("\nProdução não é tocada: a única chamada remota é o export.\n");
  process.exit(0);
}

// --------------------------------------------------------------- confirmação
if (process.stdin.isTTY) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const r = (await rl.question('\nIsto copia DADO REAL DE CLIENTE para esta máquina. Digite "copiar" para seguir: ')).trim();
  rl.close();
  if (r !== "copiar") { console.log("cancelado."); process.exit(1); }
}

// ------------------------------------------------------------------- export
console.log("\n1. Exportando produção (leitura):");
mkdirSync("work", { recursive: true });
await dormir(2500);
execFileSync(process.execPath, [WRANGLER, "d1", "export", "nexo-crm", "--remote", "--output", DUMP],
  { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
const tamanho = statSync(DUMP).size;
ok(`${DUMP} · ${(tamanho / 1024 / 1024).toFixed(1)} MB`);

// ------------------------------------------------------------------- importar
console.log("\n2. Recriando o banco local e importando:");
rmSync(STATE, { recursive: true, force: true });
mkdirSync(STATE, { recursive: true });
const banco = importarDump(DUMP);
const tabelas = local("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE '_cf_%'")[0];
if (Number(tabelas.n) >= 20) ok(`${tabelas.n} tabelas importadas em ${banco}`);
else falha(`só ${tabelas.n} tabela(s) importada(s) — o dump não entrou inteiro`);

// --------------------------------------------------------------- higienizar
/* NÃO É OPCIONAL. Sem isto a máquina fica com o hash de senha do time, os
   tokens de sessão abertos e os convites que ainda valem. */
console.log("\n3. Higienizando a cópia:");
local([
  // O CRM recusa login sem `password_hash`: zerar aqui fecha a porta de toda
  // conta real nesta máquina, sem mexer em produção.
  "UPDATE users SET password_hash = NULL, password_salt = NULL, password_iterations = NULL",
  "DELETE FROM sessions",
  "DELETE FROM invites",
  "DELETE FROM push_subscriptions",
  // Pendência de e-mail e de liberação não pode nem existir aqui.
  "DELETE FROM email_fila",
  "DELETE FROM liberacao_fila",
  "DELETE FROM webhook_events",
  // O token da Cakto guardado para reuso sai junto: ele é credencial.
  "DELETE FROM integration_cache",
].join("; "));
const sobrou = local(`SELECT
  (SELECT COUNT(*) FROM users WHERE password_hash IS NOT NULL) AS comSenha,
  (SELECT COUNT(*) FROM sessions) AS sessoes,
  (SELECT COUNT(*) FROM invites) AS convites,
  (SELECT COUNT(*) FROM push_subscriptions) AS aparelhos,
  (SELECT COUNT(*) FROM email_fila) AS emails,
  (SELECT COUNT(*) FROM integration_cache) AS cache`)[0];
if (!Number(sobrou.comSenha)) ok("nenhuma conta real tem senha válida no local");
else falha(`${sobrou.comSenha} conta(s) ainda têm senha`);
for (const [nome, n] of [["sessão", sobrou.sessoes], ["convite", sobrou.convites], ["aparelho de push", sobrou.aparelhos], ["e-mail na fila", sobrou.emails], ["token em cache", sobrou.cache]]) {
  if (!Number(n)) ok(`nenhum(a) ${nome}`);
  else falha(`${n} ${nome}(s) sobraram`);
}

// ------------------------------------------------------- o acesso da máquina
console.log("\n4. O acesso desta máquina:");
const { hashPassword } = await import("./_senha-dev.mjs");
const senha = `dev-${Buffer.from(crypto.getRandomValues(new Uint8Array(15))).toString("base64url")}`;
const { hash, salt, iterations } = await hashPassword(senha);
const id = crypto.randomUUID();
const agora = new Date().toISOString();
local([
  `DELETE FROM users WHERE email = ${cita(EMAIL_DEV)}`,
  `INSERT INTO users (id,email,name,role,password_hash,password_salt,password_iterations,active,created_at,updated_at)
     VALUES (${cita(id)},${cita(EMAIL_DEV)},'Dev Local','admin',${cita(hash)},${cita(salt)},${iterations},1,${cita(agora)},${cita(agora)})`,
].join("; "));
ok(`${EMAIL_DEV} recriado como admin`);

const arquivo = join("work", "dev-login.txt");
const antigo = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : "";
const cabecalho = [
  "# Acesso ao Nexo CRM LOCAL (so nesta maquina).",
  "#",
  "# Esta pasta (work/) esta no .gitignore.",
  `# Banco em uso: ${STATE} — COPIA DOS DADOS DE PRODUCAO de ${agora}.`,
  "# E uma copia: escrever aqui NAO chega no D1 da Cloudflare.",
  "",
  "URL:    http://127.0.0.1:5174/",
  `E-mail: ${EMAIL_DEV}`,
  `Senha:  ${senha}`,
  "        (ou clique em 'Entrar como teste (local)' na tela de login)",
  "",
].join("\n");
writeFileSync(arquivo, cabecalho + antigo.slice(antigo.indexOf("Para subir de novo") >= 0 ? antigo.indexOf("Para subir de novo") : 0), "utf8");
ok(`senha nova gravada em ${arquivo}`);

writeFileSync(join("work", "banco-escolhido.txt"), STATE, "utf8");

// ---------------------------------------------------------------- conferir
console.log("\n5. A cópia bate com produção?");
const prodNum = await prod("SELECT (SELECT COUNT(*) FROM sales) AS vendas, (SELECT COUNT(*) FROM buyers) AS compradores, (SELECT revision FROM crm_workspaces WHERE id='main') AS revisao");
const localNum = local("SELECT (SELECT COUNT(*) FROM sales) AS vendas, (SELECT COUNT(*) FROM buyers) AS compradores, (SELECT revision FROM crm_workspaces WHERE id='main') AS revisao")[0];
for (const campo of ["vendas", "compradores", "revisao"]) {
  if (String(prodNum[0][campo]) === String(localNum[campo])) ok(`${campo}: ${localNum[campo]} (igual a produção)`);
  else falha(`${campo}: local ${localNum[campo]}, produção ${prodNum[0][campo]}`);
}

/* O dump fica no disco e tem a base inteira: ele sai agora. Guardar um
   arquivo com todo comprador numa pasta de trabalho é o mesmo que o dump de
   banco que o .gitignore já proíbe. */
rmSync(DUMP, { force: true });
ok("o dump intermediário foi apagado do disco");

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else {
  console.log(`Cópia feita em ${agora}.`);
  console.log("Reinicie o servidor: powershell -NoProfile -ExecutionPolicy Bypass -File work\\subir-servidor.ps1");
}
