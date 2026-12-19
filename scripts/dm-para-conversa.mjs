// Devolve as DMs do Instagram para a caixa de entrada.
//
// Até hoje toda DM criava contato e oportunidade sozinha, e o CRM encheu de
// "Contato Instagram · 1784…" que ninguém pediu. Este script desfaz isso: a
// conversa continua em Conversas, o card some do pipeline e o contato de
// mentira some dos Leads.
//
// Só sai quem NUNCA foi tocado — precisa valer tudo:
//  - veio do Instagram e o contato não tem venda;
//  - está em "Em conversa", a etapa em que a integração o colocava;
//  - sem nota, sem resposta enviada, sem call, sem tarefa, sem follow-up;
//  - sem temperatura, SDR, closer, valor, produto ou anexo;
//  - o histórico só tem o que a própria integração escreveu.
//
// Quem alguém já trabalhou continua lead, e a conversa dele passa a apontar
// para a ficha, para a próxima mensagem cair no lugar certo.
//
//   node scripts/dm-para-conversa.mjs             ensaio
//   node scripts/dm-para-conversa.mjs --aplicar   grava
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const CONFIG = "dist/server/wrangler.deploy.json";
const APLICAR = process.argv.includes("--aplicar");
const PEDACO = 40_000;

function d1(sqlOuArquivo, { arquivo = false } = {}) {
  const args = ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm",
    "--remote", "--yes", "--json", "--config", CONFIG, arquivo ? "--file" : "--command", sqlOuArquivo];
  const saida = execFileSync(process.execPath, args, { cwd: RAIZ, encoding: "utf8", maxBuffer: 1 << 28 });
  const i = saida.indexOf("[");
  return i < 0 ? [] : JSON.parse(saida.slice(i)).flatMap((b) => b.results || []);
}
const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

const [{ data, revision }] = d1("SELECT data, revision FROM crm_workspaces WHERE id='main'");
const s = JSON.parse(data);
s.dms ||= [];

const DA_INTEGRACAO = /^(Mensagem recebida via |Lead criado|Oportunidade criada)/;
const comVenda = new Set(s.sales.map((v) => v.dealId));
const comTarefa = new Set(s.tasks.map((t) => t.dealId));
const comCall = new Set(s.meetings.map((m) => m.dealId));
const comFollowup = new Set(s.followups.map((f) => f.dealId));
const comNota = new Set(s.messages.filter((m) => m.direction !== "in").map((m) => m.dealId));

const doInstagram = s.deals.filter((d) => d.source === "Instagram");
const naoTocado = (d) =>
  d.stage === "conversation" &&
  !comVenda.has(d.id) && !comTarefa.has(d.id) && !comCall.has(d.id) &&
  !comFollowup.has(d.id) && !comNota.has(d.id) &&
  !d.notes && !d.temperature && !d.sdrId && !d.closerId && !d.product &&
  !d.value && !d.lossReason && !(d.attachments || []).length &&
  (d.history || []).every((h) => DA_INTEGRACAO.test(h.text));

const saem = doInstagram.filter(naoTocado);
const ficam = doInstagram.filter((d) => !naoTocado(d));

const porque = (d) => {
  const r = [];
  if (comVenda.has(d.id)) r.push("tem venda");
  if (comNota.has(d.id)) r.push("tem nota ou resposta");
  if (comCall.has(d.id)) r.push("tem call");
  if (comTarefa.has(d.id)) r.push("tem tarefa");
  if (comFollowup.has(d.id)) r.push("está em follow-up");
  if (d.stage !== "conversation") r.push(`etapa ${d.stage}`);
  if (d.temperature || d.sdrId || d.closerId || d.product || d.value) r.push("alguém preencheu campo");
  if ((d.history || []).some((h) => !DA_INTEGRACAO.test(h.text))) r.push("histórico com ação humana");
  return r.length ? r.join(", ") : "tocado";
};

console.log(`leads criados por DM do Instagram: ${doInstagram.length}`);
console.log(`  SAEM dos Leads (ninguém encostou):  ${saem.length}`);
console.log(`  FICAM como lead:                     ${ficam.length}`);
for (const [m, n] of Object.entries(ficam.reduce((a, d) => { const k = porque(d); a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]))
  console.log(`     ${String(n).padStart(4)} · ${m}`);
console.log(`\nleads de venda (Cakto/TMB), intocados: ${s.deals.length - doInstagram.length}`);
console.log(`mensagens que migram para a caixa de entrada: ${s.messages.filter((m) => saem.some((d) => d.id === m.dealId)).length}`);

if (!APLICAR) { console.log("\nensaio: nada foi gravado. Rode com --aplicar."); process.exit(0); }

const agora = new Date().toISOString();
const idExterno = (d) => {
  const c = s.contacts.find((x) => x.id === d.contactId);
  return { contato: c, externo: c?.externalIds?.Instagram || "" };
};
const entraNaCaixa = (d, dealId) => {
  const { contato, externo } = idExterno(d);
  if (!externo) return null;
  const id = `${d.project}:Instagram:${externo}`;
  let dm = s.dms.find((x) => x.id === id);
  if (!dm) {
    dm = { id, project: d.project, channel: "Instagram", externalContactId: externo,
      nome: /^Contato Instagram/.test(contato?.name || "") ? "" : (contato?.name || ""),
      instagram: contato?.instagram || undefined, phone: contato?.phone || undefined,
      email: contato?.email || undefined, ultimaEm: d.updatedAt || d.createdAt, mensagens: [] };
    s.dms.push(dm);
  }
  if (dealId) dm.dealId = dealId;
  return dm;
};

// Quem fica como lead: a conversa passa a apontar para a ficha.
for (const d of ficam) entraNaCaixa(d, d.id);

// Quem sai: as mensagens vão para a caixa de entrada, e o card e o contato
// saem do CRM de leads.
const idsQueSaem = new Set(saem.map((d) => d.id));
const contatosQueSaem = new Set();
for (const d of saem) {
  const dm = entraNaCaixa(d, null);
  const msgs = s.messages.filter((m) => m.dealId === d.id).sort((a, b) => a.at.localeCompare(b.at));
  if (dm) {
    for (const m of msgs) dm.mensagens.push({ id: m.id, text: m.text, at: m.at, direction: m.direction, status: m.status });
    if (dm.mensagens.length > 200) dm.mensagens = dm.mensagens.slice(-200);
    dm.ultimaEm = dm.mensagens.at(-1)?.at || dm.ultimaEm;
  }
  // Contato só sai se nenhum outro lead usar ele.
  if (!s.deals.some((x) => x.contactId === d.contactId && !idsQueSaem.has(x.id))) contatosQueSaem.add(d.contactId);
}

const semDm = saem.filter((d) => !idExterno(d).externo);
if (semDm.length) console.log(`\natenção: ${semDm.length} lead(s) sem id do Instagram no contato — ficaram onde estavam`);
const removidos = new Set(saem.filter((d) => idExterno(d).externo).map((d) => d.id));

s.messages = s.messages.filter((m) => !removidos.has(m.dealId));
s.deals = s.deals.filter((d) => !removidos.has(d.id));
s.contacts = s.contacts.filter((c) => !contatosQueSaem.has(c.id) || s.deals.some((d) => d.contactId === c.id));
s.tasks = s.tasks.filter((t) => !t.dealId || !removidos.has(t.dealId));
s.logs = (s.logs || []).filter((l) => !l.dealId || !removidos.has(l.dealId));

const tmp = `${process.env.TEMP}/nexo-dm`;
mkdirSync(tmp, { recursive: true });
const texto = JSON.stringify(s);
const pedacos = [];
for (let i = 0; i < texto.length; i += PEDACO) pedacos.push(texto.slice(i, i + PEDACO));
const arq = `${tmp}/dm.sql`;
writeFileSync(arq, [
  `UPDATE crm_workspaces SET data = '', revision = ${Number(revision) + 1}, updated_at = ${aspas(agora)} WHERE id = 'main';`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id = 'main';`),
].join("\n"), "utf8");
d1(arq, { arquivo: true });

const depois = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
console.log("\nconferindo:");
console.log(`  leads           ${depois.deals.length} (eram ${JSON.parse(data).deals.length})`);
console.log(`  contatos        ${depois.contacts.length} (eram ${JSON.parse(data).contacts.length})`);
console.log(`  caixa de entrada ${(depois.dms || []).filter((x) => !x.dealId).length} conversas sem lead · ${(depois.dms || []).filter((x) => x.dealId).length} já cadastradas`);
console.log(`  mensagens na caixa ${(depois.dms || []).reduce((n, x) => n + x.mensagens.length, 0)}`);
console.log(`  vendas          ${depois.sales.length} (não mexeu)`);
const sobrou = depois.contacts.filter((c) => /^Contato Instagram/.test(c.name)).length;
console.log(sobrou ? `  ATENÇÃO: ainda restam ${sobrou} contatos "Contato Instagram" (têm lead trabalhado)` : "  nenhum contato \"Contato Instagram\" sobrou");
