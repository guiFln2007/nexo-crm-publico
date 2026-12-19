// Cadastra pessoa na equipe e gera o link de convite, sem passar pela tela.
//
// Serve para o caso em que ninguém está logado ainda na URL publicada: é o
// mesmo caminho de `/api/equipe` com action "criar", mas rodando aqui.
//
// O que ele NÃO faz: enviar e-mail. O link é impresso e quem manda é o dono.
//
//   node scripts/cadastrar-equipe.mjs --ensaio
//   node scripts/cadastrar-equipe.mjs --aplicar
//
// Por que mexe nos dois bancos: o documento do CRM vive no SQLite da máquina
// (é ele que o CRM local lê) e uma cópia vive no D1 publicado. Gravar só num
// lado faz a pessoa existir num CRM e não existir no outro — e a próxima
// sincronização apagaria o cadastro feito só lá em cima.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdirSync, readFileSync } from "node:fs";
import { randomUUID, randomBytes, createHash } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const LOCAL = `${RAIZ}/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite`;
const CONFIG = "dist/server/wrangler.deploy.json";
const URL_PUBLICA = "https://nexo-crm.nexoborba.workers.dev";
const APLICAR = process.argv.includes("--aplicar");

/** Quem entra, com que papel e em quais operações. */
const PESSOAS = [
  { nome: "Closer Sênior", email: "closer.senior@exemplo.com", papel: "Administrador" },
  { nome: "SDR Sênior", email: "sdr.senior@exemplo.com", papel: "Administrador" },
];

const tmp = `${process.env.TEMP}/nexo-equipe`;
mkdirSync(tmp, { recursive: true });

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const agora = () => new Date().toISOString();
const daquiA = (ms) => new Date(Date.now() + ms).toISOString();

function python(codigo) {
  const arq = `${tmp}/${randomUUID()}.py`;
  writeFileSync(arq, codigo, "utf8");
  try { return execFileSync("python", [arq], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 }); }
  finally { try { unlinkSync(arq); } catch {} }
}

function d1Remoto(arquivoSql) {
  execFileSync(process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm", "--remote", "--yes", "--json", "--config", CONFIG, "--file", arquivoSql],
    { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
}

// --------------------------------------------------------------------------
// Estado atual
// --------------------------------------------------------------------------
const doc = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
r = c.execute("SELECT owner_id, data, revision FROM crm_workspaces WHERE id='main'").fetchone()
print(json.dumps({"ownerId": r[0], "data": r[1], "revision": r[2]}))
`));
let estado = JSON.parse(doc.data);

// mutateState é função pura: dá para aplicar o comando de verdade aqui, com as
// mesmas validações da tela, em vez de escrever JSON na mão.
await build({
  entryPoints: [`${RAIZ}/lib/commands.ts`], bundle: true, platform: "node", format: "esm",
  outfile: `${RAIZ}/.sites-runtime/commands.mjs`, alias: { "cloudflare:workers": `${RAIZ}/tests/stub-workers.mjs` },
});
const { mutateState } = await import(`file:///${RAIZ}/.sites-runtime/commands.mjs`);

const dono = estado.members.find((m) => m.id === doc.ownerId);
if (!dono) { console.error("não achei o dono no documento"); process.exit(1); }
const ator = { id: dono.id, isOwner: true, projects: [...estado.projects], name: dono.name, role: "Administrador", allLeads: true, finance: true, export: true };

console.log(`equipe hoje: ${estado.members.filter((m) => m.active).map((m) => `${m.name} (${m.role})`).join(", ")}`);
console.log(`operações: ${estado.projects.join(", ")}\n`);

const novos = [];
for (const p of PESSOAS) {
  const ja = estado.members.find((m) => m.email.toLowerCase() === p.email.toLowerCase());
  // Já na equipe não é motivo para parar: é o caso de reenviar convite, que é
  // o que acontece quando alguém perde o link ou ele expira.
  if (ja) {
    console.log(`  ${p.nome}: já está na equipe como ${ja.role} — gerando convite novo`);
    novos.push({ ...p, memberId: ja.id, jaEraMembro: true });
    continue;
  }
  estado = mutateState(estado, {
    type: "member.save",
    payload: { name: p.nome, email: p.email, role: p.papel, projects: [...estado.projects], active: true, allLeads: true, finance: true, export: false },
  }, ator, false);
  const criado = estado.members.find((m) => m.email.toLowerCase() === p.email.toLowerCase());
  novos.push({ ...p, memberId: criado.id });
  console.log(`  ${p.nome}: entra como ${p.papel} em ${estado.projects.length} operação(ões)`);
}

if (!novos.length) { console.log("\nnada a fazer."); process.exit(0); }

// --------------------------------------------------------------------------
// Convites
// --------------------------------------------------------------------------
// O id do convite tem de apontar para a linha que existe em `users`, e ela
// pode ser mais velha que o cadastro na equipe: Caio e Kaio já estavam lá de
// uma sessão anterior, com outro id. Apontar para o id novo derruba o insert
// no D1 por chave estrangeira (o SQLite local aceita calado, o D1 não).
const jaExistem = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
print(json.dumps({r[0]: r[1] for r in c.execute("SELECT lower(email), id FROM users")}))
`));

const convites = novos.map((p) => {
  const token = randomBytes(32).toString("hex");
  const usuarioId = jaExistem[p.email.toLowerCase()] ?? p.memberId;
  return { ...p, usuarioId, novoUsuario: !jaExistem[p.email.toLowerCase()], token, hash: sha256(token), expira: daquiA(72 * 3_600_000) };
});
for (const p of convites) {
  if (!p.novoUsuario) console.log(`  ${p.nome}: já tinha conta de acesso, o convite vai para ela`);
}

if (!APLICAR) {
  console.log("\nensaio: nada foi gravado. Rode de novo com --aplicar.");
  process.exit(0);
}

// --------------------------------------------------------------------------
// Grava: usuário, convite e documento — nos dois bancos
// --------------------------------------------------------------------------
const aspas = (s) => `'${String(s).replace(/'/g, "''")}'`;
const usuarios = convites.filter((p) => p.novoUsuario).map((p) =>
  `INSERT INTO users (id,email,name,role,active,created_at,updated_at) VALUES (${aspas(p.usuarioId)},${aspas(p.email.toLowerCase())},${aspas(p.nome)},'admin',1,${aspas(agora())},${aspas(agora())})
   ON CONFLICT(email) DO UPDATE SET name=excluded.name, role=excluded.role, active=1, updated_at=excluded.updated_at;`);
const invites = convites.map((p) =>
  `INSERT INTO invites (id,user_id,kind,token_hash,expires_at,created_by,created_at) VALUES (${aspas(randomUUID())},${aspas(p.usuarioId)},'invite',${aspas(p.hash)},${aspas(p.expira)},${aspas(dono.id)},${aspas(agora())});`);

const texto = JSON.stringify(estado);
const PEDACO = 40_000;
const pedacos = [];
for (let i = 0; i < texto.length; i += PEDACO) pedacos.push(texto.slice(i, i + PEDACO));

const sqlRemoto = [
  ...usuarios, ...invites,
  `UPDATE crm_workspaces SET data = '', revision = revision + 1, updated_at = ${aspas(agora())} WHERE id = 'main';`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id = 'main';`),
].join("\n");
const arq = `${tmp}/equipe.sql`;
writeFileSync(arq, sqlRemoto, "utf8");

console.log("\ngravando no banco local…");
python(`
import sqlite3, json, io
c = sqlite3.connect(r"${LOCAL}")
c.executescript(${JSON.stringify(sqlRemoto.replace(/\n/g, "\n"))})
c.commit()
print("ok")
`);

console.log("gravando no D1 publicado…");
d1Remoto(arq);

console.log("\nconvites gerados (ninguém recebeu nada ainda):\n");
for (const p of convites) {
  console.log(`  ${p.nome} · ${p.email}`);
  console.log(`  ${URL_PUBLICA}/definir-senha?token=${p.token}`);
  console.log(`  expira em ${new Date(p.expira).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}\n`);
}
console.log("O link define a senha. Quem manda é você.");
