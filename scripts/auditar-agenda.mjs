// O que mudou na disponibilidade dos closers, e como desfazer o que o bug fez.
//
// Em 24/11 um clique na grade gravava OUTRO horário: a grade rolava sozinha
// depois de carregada e o conteúdo andava por baixo do ponteiro. O resultado
// no banco são exceções em horários que ninguém escolheu.
//
//   node scripts/auditar-agenda.mjs                 lista (não muda nada)
//   node scripts/auditar-agenda.mjs --horas=48      outra janela
//   node scripts/auditar-agenda.mjs --desfazer      apaga o que a janela pegou
//   node scripts/auditar-agenda.mjs --local
//
// O QUE ELE DESFAZ: as exceções de dia (`agenda_excecoes`) criadas na janela,
// que é por onde o "Só este dia" grava. Regra semanal (`agenda_regras`) só é
// tocada quando pertence a uma conta de auditoria — a dos closers de verdade
// está de 20/11 e não foi atingida; se tiver sido, o script avisa em vez de
// adivinhar o que ela era antes.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const LOCAL = process.argv.includes("--local");
const DESFAZER = process.argv.includes("--desfazer");
const HORAS = Number((process.argv.find((a) => a.startsWith("--horas=")) || "--horas=24").slice(8)) || 24;
const DESDE = new Date(Date.now() - HORAS * 3_600_000).toISOString();

/** A janela que os closers têm cadastrada desde 19/11, e que é o "antes". */
const PADRAO = [["09:00", "12:00"], ["14:00", "19:00"]];
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function d1(sql, porArquivo = false) {
  const args = [WRANGLER, "d1", "execute", LOCAL ? "DB" : "nexo-crm", "--json"];
  if (LOCAL) args.push("--local", "--persist-to", join(".wrangler", "state"), "--config", join("dist", "server", "wrangler.json"));
  else args.push("--remote");
  if (porArquivo) {
    const arquivo = join(".sites-runtime", "auditoria-agenda.sql");
    writeFileSync(arquivo, sql, "utf8");
    args.push("--file", arquivo);
  } else args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

// --- quem é quem ------------------------------------------------------------
const doc = d1("SELECT data FROM crm_workspaces WHERE id = 'main'").results[0];
const estado = JSON.parse(doc.data);
const nome = (id) => {
  const m = estado.members.find((x) => x.id === id);
  if (!m) return `${id.slice(0, 8)} (fora do CRM)`;
  return `${m.name}${String(m.email || "").startsWith("auditoria+") ? " [conta de auditoria]" : ""}`;
};
const ehAuditoria = (id) => String(estado.members.find((x) => x.id === id)?.email || "").startsWith("auditoria+");
const closers = estado.members.filter((m) => m.active && (m.role === "Closer" || m.funcao === "Closer") && !ehAuditoria(m.id));

// --- o que mudou na janela --------------------------------------------------
const excecoes = d1(`SELECT id, member_id, data, tipo, COALESCE(inicio,'(dia inteiro)') inicio, COALESCE(fim,'') fim, criado_em
   FROM agenda_excecoes WHERE criado_em >= ${aspas(DESDE)} ORDER BY criado_em`).results;
const regras = d1(`SELECT id, member_id, dia, inicio, fim, criado_em
   FROM agenda_regras WHERE criado_em >= ${aspas(DESDE)} ORDER BY criado_em`).results;

console.log(`Mudanças de disponibilidade desde ${DESDE.slice(0, 16).replace("T", " ")} UTC (${HORAS}h)\n`);

if (!excecoes.length && !regras.length) console.log("  nada mudou na janela.");

if (excecoes.length) {
  console.log(`EXCEÇÕES DE DIA — ${excecoes.length} (é por aqui que o "Só este dia" grava)`);
  for (const e of excecoes) {
    const acao = e.tipo === "livre" ? "liberou" : "bloqueou";
    console.log(`  ${e.criado_em.slice(11, 19)}  ${nome(e.member_id).padEnd(26)} ${acao} ${e.data} ${e.inicio}${e.fim ? ` - ${e.fim}` : ""}`);
  }
  const porPessoa = {};
  for (const e of excecoes) porPessoa[e.member_id] = (porPessoa[e.member_id] ?? 0) + 1;
  console.log("");
  for (const [id, n] of Object.entries(porPessoa)) console.log(`  → ${nome(id)}: ${n} exceção(ões)`);
}

if (regras.length) {
  console.log(`\nREGRAS SEMANAIS tocadas na janela — ${regras.length}`);
  for (const r of regras) {
    console.log(`  ${r.criado_em.slice(11, 19)}  ${nome(r.member_id).padEnd(26)} ${DIAS[r.dia]} ${r.inicio} - ${r.fim}${ehAuditoria(r.member_id) ? "" : "  ← de uma conta REAL, confira antes"}`);
  }
}

// --- o estado atual dos closers de verdade ----------------------------------
console.log("\nJANELA SEMANAL DE CADA CLOSER AGORA:");
const problemas = [];
for (const m of closers) {
  const minhas = d1(`SELECT dia, inicio, fim FROM agenda_regras WHERE member_id = ${aspas(m.id)} ORDER BY dia, inicio`).results;
  const porDia = {};
  for (const r of minhas) (porDia[r.dia] ??= []).push(`${r.inicio}-${r.fim}`);
  const resumo = [1, 2, 3, 4, 5].map((d) => (porDia[d] ?? []).join(" ")).join(" | ");
  const certo = [1, 2, 3, 4, 5].every((d) => {
    const f = porDia[d] ?? [];
    return f.length === PADRAO.length && PADRAO.every(([i, fim], k) => f[k] === `${i}-${fim}`);
  });
  console.log(`  ${m.name.padEnd(20)} seg|ter|qua|qui|sex: ${resumo || "(vazio)"}${certo ? "" : "   ← FORA DO PADRÃO"}`);
  if (!certo) problemas.push(m);
  const fora = Object.keys(porDia).filter((d) => ![1, 2, 3, 4, 5].includes(Number(d)));
  if (fora.length) console.log(`    (e ainda ${fora.map((d) => `${DIAS[d]}: ${porDia[d].join(" ")}`).join("; ")})`);
}

// --- desfazer ---------------------------------------------------------------
if (!DESFAZER) {
  console.log(`\nEnsaio. Para apagar as ${excecoes.length} exceção(ões) da janela${regras.filter((r) => ehAuditoria(r.member_id)).length ? ` e as regras das contas de auditoria` : ""}:`);
  console.log("  node scripts/auditar-agenda.mjs --desfazer" + (LOCAL ? " --local" : ""));
  process.exit(0);
}

const comandos = [];
if (excecoes.length) comandos.push(`DELETE FROM agenda_excecoes WHERE id IN (${excecoes.map((e) => aspas(e.id)).join(",")});`);
const regrasAuditoria = regras.filter((r) => ehAuditoria(r.member_id));
if (regrasAuditoria.length) comandos.push(`DELETE FROM agenda_regras WHERE id IN (${regrasAuditoria.map((r) => aspas(r.id)).join(",")});`);

/* Closer de verdade com a janela fora do padrão: devolve as duas faixas de
   sempre. Só acontece se o bug tiver chegado na regra semanal — e aí o
   "antes" é o que está documentado, seg a sex, 09–12 e 14–19. */
for (const m of problemas) {
  comandos.push(`DELETE FROM agenda_regras WHERE member_id = ${aspas(m.id)} AND dia IN (1,2,3,4,5);`);
  for (const dia of [1, 2, 3, 4, 5]) {
    for (const [inicio, fim] of PADRAO) {
      comandos.push(`INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (${aspas(crypto.randomUUID())},${aspas(m.id)},${dia},${aspas(inicio)},${aspas(fim)},${aspas(new Date().toISOString())});`);
    }
  }
}

if (!comandos.length) {
  console.log("\nNada a desfazer.");
  process.exit(0);
}
/* UM COMANDO POR VEZ, e nao um arquivo com tudo.
   Em 24/11 o lote por `--file` apagou o que tinha de apagar e NAO inseriu as
   dez regras do closer - sem erro nenhum na saida. O script disse "janela
   devolvida", o banco continuou vazio, e so o print do dia seguinte mostrou
   que o Caio estava sem agenda. Por comando, cada escrita responde por si. */
for (const c of comandos) d1(c);
console.log("\nDESFEITO:");
console.log(`  ${excecoes.length} exceção(ões) de dia apagadas`);
if (regrasAuditoria.length) console.log(`  ${regrasAuditoria.length} regra(s) de conta de auditoria apagadas`);
for (const m of problemas) console.log(`  ${m.name}: janela semanal devolvida para seg-sex 09:00-12:00 e 14:00-19:00`);

// Conferencia no banco: desfazer que nao grava e pior do que nao desfazer.
let tudoCerto = true;
for (const m of problemas) {
  const depois = d1(`SELECT COUNT(*) n FROM agenda_regras WHERE member_id = ${aspas(m.id)}`).results[0].n;
  const esperadas = 5 * PADRAO.length;
  if (depois !== esperadas) {
    tudoCerto = false;
    console.log(`  AVISO: ${m.name} ficou com ${depois} regra(s), e nao ${esperadas}.`);
  }
}
const sobraram = d1(`SELECT COUNT(*) n FROM agenda_excecoes WHERE criado_em >= ${aspas(DESDE)}`).results[0].n;
if (sobraram) {tudoCerto = false; console.log(`  AVISO: ainda ha ${sobraram} excecao(oes) na janela.`);}
console.log(tudoCerto
  ? "\nConferido no banco: está como devia."
  : "\nConfira com: node scripts/auditar-agenda.mjs" + (LOCAL ? " --local" : ""));
