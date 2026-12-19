// Ensaio das métricas com gente de mentira, no banco local.
//
// Cria um SDR e um closer de teste, faz login de verdade com cada um e monta
// pela API o caminho inteiro de um lead: conversa, temperatura, call marcada,
// call realizada, fechamento, perda e devolução. Depois disso a tela de
// Métricas tem o que mostrar, e dá para conferir número contra número.
//
//   node scripts/_ensaio-metricas.mjs montar     cria tudo e imprime o esperado
//   node scripts/_ensaio-metricas.mjs limpar     remove o que foi criado
//
// Só toca no banco da máquina. Nada daqui vai para a Cloudflare.
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { randomUUID, randomBytes, createHash } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const LOCAL = `${RAIZ}/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite`;
const BASE = "http://127.0.0.1:5173";
const MARCA = "[ENSAIO]"; // tudo que for criado leva isto no nome
const SENHA = "Ensaio#" + randomBytes(6).toString("hex");

const PESSOAS = [
  { nome: `${MARCA} Ana SDR`, email: "ana.ensaio@example.com", papel: "SDR" },
  { nome: `${MARCA} Bruno Closer`, email: "bruno.ensaio@example.com", papel: "Closer" },
];

const tmp = `${process.env.TEMP}/nexo-ensaio`;
mkdirSync(tmp, { recursive: true });
const arqSessoes = `${tmp}/sessoes.json`;

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const agora = () => new Date().toISOString();

function python(codigo) {
  const arq = `${tmp}/${randomUUID()}.py`;
  writeFileSync(arq, codigo, "utf8");
  try { return execFileSync("python", [arq], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }); }
  finally { try { unlinkSync(arq); } catch {} }
}

const sql = (texto) => python(`
import sqlite3
c = sqlite3.connect(r"${LOCAL}")
c.executescript(${JSON.stringify(texto)})
c.commit()
print("ok")
`);

const consulta = (texto) => JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
print(json.dumps([list(r) for r in c.execute(${JSON.stringify(texto)})]))
`));

/** Chamada à API do CRM com a sessão de alguém. */
async function api(caminho, corpo, cookie) {
  const r = await fetch(`${BASE}${caminho}`, {
    method: corpo ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Origin: BASE,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { /* html */ }
  return { status: r.status, json, texto, cookie: r.headers.get("set-cookie") };
}

const comando = process.argv[2] ?? "montar";

// ===========================================================================
// LIMPAR
// ===========================================================================
if (comando === "limpar") {
  const backup = `${process.env.TEMP}/nexo-backup/documento-antes-do-ensaio.json`;
  if (!existsSync(backup)) { console.error("sem backup do documento — não vou limpar às cegas"); process.exit(2); }
  const doc = readFileSync(backup, "utf8");

  // O documento volta inteiro ao que era: assim lead, reunião, devolução e
  // membro de teste somem juntos, sem caça a id.
  const pedacos = [];
  for (let i = 0; i < doc.length; i += 40_000) pedacos.push(doc.slice(i, i + 40_000));
  const aspas = (s) => `'${s.replace(/'/g, "''")}'`;
  sql([
    `UPDATE crm_workspaces SET data = '' WHERE id = 'main';`,
    ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id = 'main';`),
    `UPDATE crm_workspaces SET revision = revision + 1, updated_at = ${aspas(agora())} WHERE id = 'main';`,
    // Sessão, convite e usuário de teste saem do banco.
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%.ensaio@example.com');`,
    `DELETE FROM invites  WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%.ensaio@example.com');`,
    `DELETE FROM login_attempts WHERE email LIKE '%.ensaio@example.com';`,
    `DELETE FROM users WHERE email LIKE '%.ensaio@example.com';`,
  ].join("\n"));

  const sobrou = consulta(`SELECT (SELECT COUNT(*) FROM users WHERE email LIKE '%.ensaio@example.com'),
    (SELECT COUNT(*) FROM invites WHERE user_id NOT IN (SELECT id FROM users)),
    (SELECT COUNT(*) FROM sessions WHERE user_id NOT IN (SELECT id FROM users)),
    (SELECT json_array_length(json_extract(data,'$.deals')) FROM crm_workspaces WHERE id='main'),
    (SELECT json_array_length(json_extract(data,'$.meetings')) FROM crm_workspaces WHERE id='main'),
    (SELECT json_array_length(json_extract(data,'$.members')) FROM crm_workspaces WHERE id='main')`)[0];
  console.log("depois da limpeza:");
  console.log(`  usuários de ensaio: ${sobrou[0]}`);
  console.log(`  convites órfãos:    ${sobrou[1]}`);
  console.log(`  sessões órfãs:      ${sobrou[2]}`);
  console.log(`  leads:              ${sobrou[3]}`);
  console.log(`  reuniões:           ${sobrou[4]}`);
  console.log(`  membros:            ${sobrou[5]}`);
  try { unlinkSync(arqSessoes); } catch {}
  process.exit(0);
}

// ===========================================================================
// MONTAR
// ===========================================================================
const estadoAntes = consulta(`SELECT json_array_length(json_extract(data,'$.deals')),
  json_array_length(json_extract(data,'$.meetings')) FROM crm_workspaces WHERE id='main'`)[0];
console.log(`antes: ${estadoAntes[0]} leads, ${estadoAntes[1]} reuniões\n`);

// --- 1. gente -------------------------------------------------------------
const { build } = await import("esbuild");
await build({
  entryPoints: [`${RAIZ}/lib/commands.ts`], bundle: true, platform: "node", format: "esm",
  outfile: `${RAIZ}/.sites-runtime/commands.mjs`, alias: { "cloudflare:workers": `${RAIZ}/tests/stub-workers.mjs` },
});
const { mutateState } = await import(`file:///${RAIZ}/.sites-runtime/commands.mjs`);

const docAtual = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
r = c.execute("SELECT owner_id, data FROM crm_workspaces WHERE id='main'").fetchone()
print(json.dumps({"ownerId": r[0], "data": r[1]}))
`));
let estado = JSON.parse(docAtual.data);
const dono = estado.members.find((m) => m.id === docAtual.ownerId);
const ator = { id: dono.id, isOwner: true, projects: [...estado.projects], name: dono.name, role: "Administrador", allLeads: true, finance: true, export: true };
const OPERACAO = estado.projects[0];

const criados = [];
for (const p of PESSOAS) {
  estado = mutateState(estado, {
    type: "member.save",
    payload: { name: p.nome, email: p.email, role: p.papel, projects: [OPERACAO], active: true, allLeads: false, finance: p.papel === "Closer", export: false },
  }, ator, false);
  const m = estado.members.find((x) => x.email.toLowerCase() === p.email);
  criados.push({ ...p, memberId: m.id });
}

const aspas = (s) => `'${String(s).replace(/'/g, "''")}'`;
const texto = JSON.stringify(estado);
const pedacos = [];
for (let i = 0; i < texto.length; i += 40_000) pedacos.push(texto.slice(i, i + 40_000));

const tokens = criados.map((p) => ({ ...p, token: randomBytes(32).toString("hex") }));
sql([
  ...tokens.map((p) => `INSERT INTO users (id,email,name,role,active,created_at,updated_at) VALUES (${aspas(p.memberId)},${aspas(p.email)},${aspas(p.nome)},'member',1,${aspas(agora())},${aspas(agora())});`),
  ...tokens.map((p) => `INSERT INTO invites (id,user_id,kind,token_hash,expires_at,created_by,created_at) VALUES (${aspas(randomUUID())},${aspas(p.memberId)},'invite',${aspas(sha256(p.token))},${aspas(new Date(Date.now() + 3_600_000).toISOString())},${aspas(dono.id)},${aspas(agora())});`),
  `UPDATE crm_workspaces SET data = '' WHERE id='main';`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id='main';`),
  `UPDATE crm_workspaces SET revision = revision + 1, updated_at = ${aspas(agora())} WHERE id='main';`,
].join("\n"));
console.log(`criados: ${criados.map((c) => `${c.nome} (${c.papel})`).join(", ")}`);

// --- 2. senha e sessão de verdade -----------------------------------------
const sessoes = {};
for (const p of tokens) {
  const r = await api("/api/auth", { action: "definir-senha", token: p.token, password: SENHA });
  if (r.status !== 200) { console.error(`falha ao definir senha de ${p.nome}: ${r.status} ${r.texto.slice(0, 120)}`); process.exit(1); }
  const login = await api("/api/auth", { action: "login", email: p.email, password: SENHA });
  const cookie = (login.cookie || "").split(";")[0];
  if (!cookie) { console.error(`sem cookie para ${p.nome}: ${login.status} ${login.texto.slice(0, 120)}`); process.exit(1); }
  sessoes[p.papel] = { cookie, email: p.email, memberId: p.memberId, nome: p.nome };
  console.log(`  sessão aberta: ${p.nome}`);
}
writeFileSync(arqSessoes, JSON.stringify({ senha: SENHA, sessoes }, null, 2), "utf8");

const sdr = sessoes.SDR, closer = sessoes.Closer;

// --- 3. o caminho do lead, pela API ---------------------------------------
// O CRM usa revisão otimista: o comando carrega a revisão que o cliente viu, e
// o servidor recusa se outra sessão gravou no meio. Aqui a revisão é relida
// antes de cada comando, porque somos duas sessões escrevendo em sequência.
const crm = async (type, payload, quem) => {
  const atual = await api("/api/crm", null, quem.cookie);
  const revision = atual.json?.revision;
  const r = await api("/api/crm", { type, payload, revision }, quem.cookie);
  if (r.status !== 200) throw new Error(`${type}: ${r.status} ${r.texto.slice(0, 200)}`);
  return r.json.state ?? r.json;
};

// A agenda só aceita horário futuro e dentro do expediente (09h-18h de
// Brasília). Então a call de ensaio fica amanhã às 10h — e a conferência da
// tela usa "até amanhã" por causa disso.
const amanhaAs = (hora) => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.toISOString().slice(0, 10)}T${String(hora).padStart(2, "0")}:00:00-03:00`;
};
const LEADS = [
  { nome: `${MARCA} Lead quente`, temperatura: "quente", desfecho: "won", valor: 500000 },
  { nome: `${MARCA} Lead morno`, temperatura: "aquecido", desfecho: "lost", motivo: "Preço" },
  { nome: `${MARCA} Lead frio`, temperatura: "frio", desfecho: "devolver" },
  { nome: `${MARCA} Lead sem call`, temperatura: null, desfecho: "nada" },
];

const feitos = [];
for (const l of LEADS) {
  const st = await crm("lead.save", {
    name: l.nome, project: OPERACAO, source: "Instagram", value: 0,
    ownerId: sdr.memberId, sdrId: sdr.memberId, closerId: closer.memberId, stage: "conversation",
  }, sdr);
  const d = st.deals.find((x) => st.contacts.find((c) => c.id === x.contactId)?.name === l.nome);
  feitos.push({ ...l, id: d.id });
  if (l.temperatura) await crm("lead.temperatura", { dealId: d.id, temperatura: l.temperatura }, sdr);
}
console.log(`  ${feitos.length} leads criados pelo SDR`);

// Três deles ganham call marcada pelo SDR.
// Uma por horário: a agenda recusa duas calls do mesmo closer no mesmo
// horário, que é exatamente o que ela tem de fazer.
let hora = 10;
for (const l of feitos.filter((x) => x.desfecho !== "nada")) {
  await crm("meeting.save", { dealId: l.id, start: amanhaAs(hora++), ownerId: closer.memberId, duration: 45 }, sdr);
}
console.log("  3 calls marcadas");

// O closer realiza duas, registra o pitch e decide.
const estadoAgora = (await api("/api/crm", null, closer.cookie)).json.state;
const reunioes = estadoAgora.meetings.filter((m) => feitos.some((f) => f.id === m.dealId));
for (const l of feitos.filter((x) => ["won", "lost"].includes(x.desfecho))) {
  const m = reunioes.find((r) => r.dealId === l.id);
  await crm("feedback.save", {
    dealId: l.id, meetingId: m.id, kind: "Closer", pitch: "Diagnóstico e oferta",
    reason: l.desfecho === "won" ? "Entendeu o valor" : "Achou caro", outcome: l.desfecho,
    // O registro do pitch exige dizer como o lead chegou e como saiu: é o que
    // alimenta o Mapa de Consciência.
    awarenessBefore: "Reconhece o problema",
    awarenessAfter: l.desfecho === "won" ? "Pronto para decidir" : "Conhece a oferta",
  }, closer);
  await crm("meeting.status", { id: m.id, status: "Realizada" }, closer);
  if (l.desfecho === "won") {
    await crm("lead.move", { dealId: l.id, stage: "won", gross: l.valor, method: "Pix", due: new Date().toISOString().slice(0, 10), reason: "Fechou na call" }, closer);
  } else {
    await crm("lead.move", { dealId: l.id, stage: "lost", reason: "Achou caro", lossReason: l.motivo }, closer);
  }
}
console.log("  2 calls realizadas: 1 WIN, 1 LOSS");

// E devolve a terceira.
const devolvido = feitos.find((x) => x.desfecho === "devolver");
await crm("call.devolver", { dealId: devolvido.id, motivo: "Fora do perfil", detalhe: "Sem operação rodando" }, closer);
console.log("  1 call devolvida ao SDR");

// --- 4. o que a tela TEM de mostrar ---------------------------------------
console.log(`\nesperado na tela (operação ${OPERACAO}, período de hoje):`);
console.log(`  SDR ${sdr.nome}`);
console.log(`    conversas 4 · qualificados 3 (1 quente, 1 aquecido, 1 frio) · marcadas 3 · feitas 2`);
console.log(`    devolvidas 1 (Fora do perfil) · WIN 1 · valor R$ 5.000,00`);
console.log(`  Closer ${closer.nome}`);
console.log(`    calls feitas 2 · WIN 1 · LOSS 1 · conversão 50% · ticket R$ 5.000,00 · perdeu por Preço`);
console.log(`\nsenha dos dois (só existe nesta máquina): ${SENHA}`);
console.log(`sessões salvas em ${arqSessoes}`);
