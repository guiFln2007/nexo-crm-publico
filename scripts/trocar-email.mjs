// Trocar o E-MAIL DE LOGIN de quem já está no CRM, sem criar pessoa nova.
//
//   node scripts/trocar-email.mjs              ensaio: confere, mostra e não grava
//   node scripts/trocar-email.mjs --aplicar    grava (com backup antes)
//
// O e-mail não é só o login: é por ele que
//
//   - `atorDoPedido` casa a CONTA (`users`) com a FICHA (`members`);
//   - `percentDoSocio` (lib/crm.ts) acha a fatia de sócio em `divisao.socios`.
//     Trocar um e não o outro faz o sênior PERDER os 25% dele em silêncio —
//     o número continua saindo, só que menor;
//   - `avisarPessoa` (lib/push.ts) encontra os aparelhos;
//   - `sale_commissions` guarda o que já foi avisado a quem.
//
// E tem a armadilha que faz isto virar script em vez de um UPDATE: a lista
// `ALLOWED` de `lib/auth.ts` é semente de `ensureUsers`, que roda em TODA
// autenticação com `INSERT ... ON CONFLICT(email)`. Trocar só o banco faz
// renascer uma CONTA FANTASMA com o endereço antigo, com uuid novo e sem
// senha, no primeiro login de qualquer pessoa. Por isso o código vai junto, e
// o script confere no fim se alguma fantasma nasceu.
//
// O documento tem meio megabyte: ele é reescrito DENTRO do banco com
// `replace()` na coluna, porque não cabe em `--command` (o Windows recusa com
// ENAMETOOLONG) nem em `--file` (SQLITE_TOOBIG). De quebra isso mata a corrida:
// a substituição vale sobre o que estiver gravado no instante da escrita.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const APLICAR = process.argv.includes("--aplicar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

/* Quem troca. O id é a prova de que é a MESMA pessoa — nada aqui cria gente. */
const TROCAS = [
  /* 08/12: o Closer Sênior passou a usar `caioalvesconsulting`. É a MESMA conta
     — mesmo id, mesmo cargo, mesma marca de sênior e os mesmos 25% de sócio.
     Conta nova aqui tiraria dele a agenda, os cards e a comissão, e o erro
     só apareceria no fechamento do mês. */
  { nome: "Closer Sênior", id: "fcd96ed9-e02e-4bd0-aefb-245e2e685150", de: "closer.senior.antigo@exemplo.com", para: "closer.senior@exemplo.com" },
];

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

function d1(sql) {
  const saida = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}
const documento = () => JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);

/** A fatia de sócio de uma pessoa, pela MESMA regra de `lib/crm.ts`. */
const percentDoSocio = (st, email) => {
  const div = st.divisao ?? st.settings?.divisao;
  const s = (div?.socios ?? []).find((x) => (x.email || "").trim().toLowerCase() === email.toLowerCase());
  return typeof s?.percent === "number" ? s.percent : null;
};

const retrato = (st, email) => {
  const m = (st.members ?? []).find((x) => (x.email || "").trim().toLowerCase() === email.toLowerCase());
  const u = d1(`SELECT id, email, name, role, active FROM users WHERE email = ${cita(email)}`)[0];
  return {
    ficha: m ? { id: m.id, nome: m.name, cargo: m.role, funcao: m.funcao || "—", senior: !!m.senior } : null,
    conta: u ? { id: u.id, nome: u.name, role: u.role, ativo: u.active } : null,
    socioPercent: percentDoSocio(st, email),
    regrasDeAgenda: m ? Number(d1(`SELECT COUNT(*) AS n FROM agenda_regras WHERE member_id = ${cita(m.id)}`)[0]?.n ?? 0) : 0,
    referenciasNoDocumento: m ? (JSON.stringify(st).match(new RegExp(m.id, "g")) || []).length : 0,
  };
};

console.log(APLICAR ? "APLICANDO (com backup)\n" : "ENSAIO — nada será gravado\n");

const antes = documento();
const fotoAntes = {};

console.log("Antes:");
for (const t of TROCAS) {
  const r = retrato(antes, t.de);
  fotoAntes[t.id] = r;
  if (!r.ficha) { falha(`${t.nome}: não achei a ficha com ${t.de}`); continue; }
  if (!r.conta) { falha(`${t.nome}: não achei a conta com ${t.de}`); continue; }
  if (r.ficha.id !== t.id || r.conta.id !== t.id) {
    falha(`${t.nome}: ids não batem — ficha ${r.ficha.id}, conta ${r.conta.id}, esperado ${t.id}`);
    continue;
  }
  ok(`${t.nome} · id ${t.id.slice(0, 8)} (ficha e conta no MESMO id) · cargo ${r.ficha.cargo} · função ${r.ficha.funcao} · sênior ${r.ficha.senior} · sócio ${r.socioPercent}% · ${r.regrasDeAgenda} regras de agenda · ${r.referenciasNoDocumento} referências`);

  const jaExiste = d1(`SELECT id, name FROM users WHERE email = ${cita(t.para)}`)[0];
  if (jaExiste) falha(`${t.para} JÁ É de uma conta (${jaExiste.name}) — trocar criaria conflito`);
  else ok(`${t.para} está livre`);

  const ocorrencias = (JSON.stringify(antes).match(new RegExp(t.de.replace(/[.+]/g, "\\$&"), "gi")) || []).length;
  if (ocorrencias === 2) ok(`${t.de} aparece 2x no documento (a ficha e o sócio) — é o esperado`);
  else falha(`${t.de} aparece ${ocorrencias}x no documento, e não 2 — confira antes de trocar`);
}

if (falhas.length) {
  console.log(`\n${falhas.length} impedimento(s). Nada foi gravado.`);
  process.exit(1);
}

if (!APLICAR) {
  console.log("\nDepois (o que vai ficar):");
  for (const t of TROCAS) {
    const r = fotoAntes[t.id];
    console.log(`  ${t.nome}: ${t.de} -> ${t.para}`);
    console.log(`    id ${t.id} · cargo ${r.ficha.cargo} · função ${r.ficha.funcao} · sênior ${r.ficha.senior} · sócio ${r.socioPercent}% · agenda e histórico intactos`);
  }
  console.log("\nO que muda, por lugar:");
  console.log("  users.email            o login");
  console.log("  members[].email        a ficha da equipe (mesmo id)");
  console.log("  divisao.socios[].email a fatia de sócio, que é casada POR E-MAIL");
  console.log("  lib/auth.ts ALLOWED    senão `ensureUsers` recria a conta antiga no próximo login");
  console.log("  lib/operations.ts      a divisão padrão de uma operação nova");
  console.log("\nPara gravar: node scripts/trocar-email.mjs --aplicar\n");
  process.exit(0);
}

// ------------------------------------------------------------------ backup
const PASTA = join("backups-local");
mkdirSync(PASTA, { recursive: true });
const selo = new Date().toISOString().replace(/[:.]/g, "-");
const arquivo = join(PASTA, `troca-email-${selo}.json`);
writeFileSync(arquivo, JSON.stringify({
  quando: new Date().toISOString(),
  trocas: TROCAS,
  antes: fotoAntes,
  users: d1("SELECT id, email, name, role, active FROM users"),
  documento: antes,
}, null, 2), "utf8");
console.log(`\nbackup: ${arquivo}`);

// ------------------------------------------------------------------ gravar
console.log("\nGravando:");
for (const t of TROCAS) {
  /* Os três numa transação só: o wrangler manda vários comandos num
     `--command` como UM batch do D1. Separar deixaria a pessoa com o login
     num e-mail e a fatia de sócio no outro. */
  d1([
    `UPDATE users SET email = ${cita(t.para)}, updated_at = ${cita(new Date().toISOString())} WHERE id = ${cita(t.id)}`,
    `UPDATE crm_workspaces SET data = replace(data, ${cita(t.de)}, ${cita(t.para)}) WHERE id = 'main'`,
    `UPDATE sale_commissions SET email = ${cita(t.para)} WHERE email = ${cita(t.de)}`,
  ].join("; "));
  ok(`${t.nome}: ${t.de} -> ${t.para}`);
}

// ----------------------------------------------------------------- conferir
console.log("\nDepois:");
const depois = documento();
for (const t of TROCAS) {
  const r = retrato(depois, t.para);
  const a = fotoAntes[t.id];
  if (!r.ficha || !r.conta) { falha(`${t.nome}: sumiu da ficha ou da conta`); continue; }
  if (r.ficha.id !== t.id || r.conta.id !== t.id) { falha(`${t.nome}: o id mudou`); continue; }
  const igual = r.ficha.cargo === a.ficha.cargo && r.ficha.funcao === a.ficha.funcao
    && r.ficha.senior === a.ficha.senior && r.socioPercent === a.socioPercent
    && r.regrasDeAgenda === a.regrasDeAgenda && r.referenciasNoDocumento === a.referenciasNoDocumento;
  if (igual) ok(`${t.nome} <${t.para}> · id ${t.id.slice(0, 8)} · cargo ${r.ficha.cargo} · função ${r.ficha.funcao} · sênior ${r.ficha.senior} · sócio ${r.socioPercent}% · ${r.regrasDeAgenda} regras · ${r.referenciasNoDocumento} referências`);
  else falha(`${t.nome}: algo mudou além do e-mail — antes ${JSON.stringify(a)} depois ${JSON.stringify(r)}`);

  const sobrou = d1(`SELECT id, name FROM users WHERE email = ${cita(t.de)}`)[0];
  if (sobrou) falha(`CONTA FANTASMA com o e-mail antigo: ${sobrou.id} (${sobrou.name}) — o ALLOWED de lib/auth.ts ainda tem ${t.de}?`);
  else ok(`nenhuma conta sobrou com ${t.de}`);
}

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s). O backup está em ${arquivo}`); process.exitCode = 1; }
else console.log("Troca feita. PUBLIQUE o código agora (ALLOWED), senão o próximo login recria a conta antiga.");
