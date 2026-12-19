// Sobrou alguma coisa de teste em produção?
//
// O script que cria as contas de auditoria também as apaga — mas "o script
// disse que apagou" já se provou insuficiente uma vez: em 24/11 ele relatou
// ter devolvido a agenda de um closer e o banco seguiu vazio. Esta varredura
// é independente: não confia em nenhum relatório, olha o banco e o documento
// procurando rastro de conta, lead, venda, horário ou contato de teste.
//
//   node scripts/varrer-teste-producao.mjs
//   node scripts/varrer-teste-producao.mjs --local
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const LOCAL = process.argv.includes("--local");

function d1(sql) {
  const args = [WRANGLER, "d1", "execute", LOCAL ? "DB" : "nexo-crm", "--json"];
  if (LOCAL) args.push("--local", "--persist-to", join(".wrangler", "state"), "--config", join("dist", "server", "wrangler.json"));
  else args.push("--remote");
  args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

/* O que denuncia um rastro de teste. Deliberadamente amplo: é melhor olhar um
   falso positivo do que deixar uma conta com acesso ao CRM de verdade. */
const SUSPEITO = /auditoria|\bteste\b|\btest\b|nexo\.local|qa@|exemplo\.com|example\.com/i;
const achados = [];

// --- tabelas ---------------------------------------------------------------
const contas = d1("SELECT id, email, name, role, active FROM users").results;
for (const u of contas) {
  if (SUSPEITO.test(`${u.email} ${u.name}`)) achados.push(`conta: ${u.email} (${u.name}, ${u.role})`);
}
console.log(`contas no banco: ${contas.length}`);
for (const u of contas) console.log(`  ${u.email} · ${u.name} · ${u.role}${u.active ? "" : " (inativa)"}`);

const compradores = d1(`SELECT id, name, email FROM buyers WHERE email LIKE '%auditoria%' OR email LIKE '%nexo.local%' OR name LIKE '%auditoria%' OR name LIKE '%teste%'`).results;
for (const b of compradores) achados.push(`comprador: ${b.name} <${b.email}>`);

const vendas = d1(`SELECT s.id, s.product_name, s.net_cents, b.name, b.email FROM sales s LEFT JOIN buyers b ON b.id = s.buyer_id
   WHERE b.email LIKE '%auditoria%' OR b.email LIKE '%nexo.local%' OR b.name LIKE '%auditoria%' OR s.order_id LIKE '%auditoria%'`).results;
for (const v of vendas) achados.push(`venda: ${v.product_name} de ${v.name} (${(Number(v.net_cents) / 100).toFixed(2)})`);

/* Horário sem dono: a conta foi embora e a regra dela ficou. É o rastro mais
   fácil de esquecer, porque não aparece em tela nenhuma. */
const orfas = d1(`SELECT r.member_id, COUNT(*) n FROM agenda_regras r
   WHERE r.member_id NOT IN (SELECT id FROM users) GROUP BY r.member_id`).results;
const orfasExc = d1(`SELECT e.member_id, COUNT(*) n FROM agenda_excecoes e
   WHERE e.member_id NOT IN (SELECT id FROM users) GROUP BY e.member_id`).results;

// --- documento --------------------------------------------------------------
const doc = d1("SELECT data FROM crm_workspaces WHERE id = 'main'").results[0];
const estado = JSON.parse(doc.data);
const membros = estado.members ?? [];
const idsMembros = new Set(membros.map((m) => m.id));
for (const m of membros) {
  if (SUSPEITO.test(`${m.email || ""} ${m.name || ""}`)) achados.push(`membro no CRM: ${m.name} <${m.email || "sem e-mail"}>`);
}
console.log(`\nmembros no documento: ${membros.length}`);
for (const m of membros) console.log(`  ${m.name} · ${m.email || "sem e-mail"} · ${m.role}${m.funcao ? ` (${m.funcao})` : ""}`);

for (const c of estado.contacts ?? []) {
  if (SUSPEITO.test(c.name || "")) achados.push(`contato: ${c.name}`);
}
for (const d of estado.deals ?? []) {
  const c = (estado.contacts ?? []).find((x) => x.id === d.contactId);
  if (c && SUSPEITO.test(c.name || "")) achados.push(`lead: ${c.name} (${d.stage})`);
}
/* Reunião de lead que não existe mais: o lead foi apagado e a call ficou
   pendurada, ocupando o horário do closer para sempre. */
const idsDeals = new Set((estado.deals ?? []).map((d) => d.id));
for (const m of estado.meetings ?? []) {
  if (!idsDeals.has(m.dealId)) achados.push(`call órfã: ${m.start} de ${membros.find((x) => x.id === m.ownerId)?.name || m.ownerId}`);
}
for (const id of [...new Set([...orfas.map((o) => o.member_id), ...orfasExc.map((o) => o.member_id)])]) {
  if (!idsMembros.has(id)) {
    const n = (orfas.find((o) => o.member_id === id)?.n ?? 0) + (orfasExc.find((o) => o.member_id === id)?.n ?? 0);
    achados.push(`horário sem dono: ${n} linha(s) de ${id.slice(0, 8)}`);
  }
}

console.log("");
if (!achados.length) console.log("Nada de teste em produção: nenhuma conta, lead, venda, contato, call ou horário de auditoria.");
else {
  console.log(`${achados.length} rastro(s) de teste:`);
  for (const a of achados) console.log(`  ${a}`);
}
process.exit(achados.length ? 1 : 0);
