// Abrir a agenda de TODO CLOSER ATIVO: 24 horas, sete dias.
//
//   node scripts/abrir-agenda-24h.mjs                    ensaio, não grava nada
//   node scripts/abrir-agenda-24h.mjs --aplicar          grava, com backup
//   node scripts/abrir-agenda-24h.mjs --repor=<arquivo>  devolve a grade de antes
//   node scripts/abrir-agenda-24h.mjs --repor=<arquivo> --so=<id|nome>
//
// ISTO SOBRESCREVE ESCOLHA DE GENTE, e é por isso que não é um UPDATE.
//
// A grade que está no ar foi montada à mão por cada closer: 09–12 e 14–19 nos
// quatro, com o almoço recortado, o sábado 13–18 do Mateus, a sexta até 23h do
// Felipe, a quarta 22:30–23:30 do Caio. No modelo do CRM o fora da faixa NÃO É
// DADO — é ausência —, então não há como distinguir "o closer fechou isto de
// propósito" de "ninguém preencheu". Abrir 24/7 por cima apaga as duas coisas
// junto, e sem rastro.
//
// Daí as duas redes de segurança, e as duas são necessárias:
//
//   1. o ARQUIVO em `backups-local/`, com a grade de cada um como estava. O
//      `--repor` devolve a de todos, ou a de uma pessoa com `--so`;
//   2. uma linha de HISTÓRICO DA AGENDA por dia da semana e por pessoa, com o
//      retrato de antes. É a rede que importa, porque o closer a alcança
//      sozinho: ele abre o histórico na própria Agenda e desfaz o dia que não
//      queria aberto, sem pedir nada a ninguém.
//
// Call marcada não é tocada: disponibilidade e `meetings` são coisas
// separadas, e a call segue ocupando o horário dela (`blocosDoDia` devolve
// `ocupado`, e o SDR não recebe aquele horário de novo).
//
// NÃO EXISTE CRON AQUI, e não é esquecimento. Regra de `agenda_regras` não tem
// prazo: `dia = 2, 00:00–24:00` vale toda terça, para sempre. "Preencher
// sempre os próximos 30 dias e renovar" só faria sentido gravando exceções por
// data, e ali a renovação reabriria, toda semana, o horário que o closer
// tivesse fechado — porque o fechamento dele é a ausência da faixa, e ausência
// é exatamente o que a renovação preenche de volta.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const APLICAR = process.argv.includes("--aplicar");
const arg = (n) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : ""; };
const REPOR = arg("repor");
const SO = arg("so").toLowerCase();
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const DIAS_LONGOS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const cita = (v) => (v === null || v === undefined ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);
const uuid = () => crypto.randomUUID();
const agora = () => new Date().toISOString();

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

const documento = () => JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
const funcaoDe = (m) => m.funcao || (m.role === "SDR" || m.role === "Closer" ? m.role : "");

/** A grade de uma pessoa, por dia da semana, e as exceções dela. */
function gradeDe(memberId) {
  const regras = d1(`SELECT dia, inicio, fim FROM agenda_regras WHERE member_id = ${cita(memberId)} ORDER BY dia, inicio`);
  const excecoes = d1(`SELECT data, tipo, inicio, fim FROM agenda_excecoes WHERE member_id = ${cita(memberId)} ORDER BY data`);
  return { regras, excecoes };
}

const porDia = (regras, dia) => regras.filter((r) => r.dia === dia).map((r) => ({ inicio: r.inicio, fim: r.fim }));
const escrever = (faixas) => (faixas.length ? faixas.map((f) => `${f.inicio}-${f.fim}`).join(", ") : "(nada)");
const jaAberto = (faixas) => faixas.length === 1 && faixas[0].inicio === "00:00" && faixas[0].fim === "24:00";

/** Os closers ativos, na ordem em que aparecem na equipe. */
function closersAtivos(st) {
  return (st.members ?? [])
    .filter((m) => m.active !== false && funcaoDe(m) === "Closer")
    .map((m) => ({ id: m.id, nome: m.name, cargo: m.role, funcao: funcaoDe(m), senior: !!m.senior }));
}

// ===========================================================================
// repor
// ===========================================================================
if (REPOR) {
  const salvo = JSON.parse(readFileSync(REPOR, "utf8"));
  const alvos = salvo.closers.filter((c) => !SO || c.id.toLowerCase().startsWith(SO) || c.nome.toLowerCase().includes(SO));
  if (!alvos.length) { console.log(`ninguém no backup casa com "${SO}"`); process.exit(2); }

  console.log(`Repondo a grade de ${new Date(salvo.quando).toLocaleString("pt-BR")}\n`);
  for (const c of alvos) {
    const comandos = [`DELETE FROM agenda_regras WHERE member_id = ${cita(c.id)}`];
    for (const r of c.antes.regras) {
      comandos.push(`INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (${cita(uuid())},${cita(c.id)},${r.dia},${cita(r.inicio)},${cita(r.fim)},${cita(agora())})`);
    }
    d1(comandos.join("; "));
    const depois = gradeDe(c.id).regras;
    if (depois.length === c.antes.regras.length) ok(`${c.nome}: ${depois.length} regra(s) de volta`);
    else falha(`${c.nome}: reposto ${depois.length}, esperado ${c.antes.regras.length}`);
  }
  console.log("");
  if (falhas.length) process.exitCode = 1;
  else console.log("Grade reposta.");
} else {

// ===========================================================================
// abrir
// ===========================================================================
console.log(APLICAR ? "APLICANDO (com backup)\n" : "ENSAIO — nada será gravado\n");

const st = documento();
const closers = closersAtivos(st);
if (!closers.length) { console.log("nenhum closer ativo na equipe."); process.exit(1); }

const instante = agora();
const futuras = (st.meetings ?? []).filter((m) => m.start > instante && m.status !== "Cancelada");

console.log(`Closers ativos: ${closers.length}`);
const fotoAntes = [];
for (const c of closers) {
  const antes = gradeDe(c.id);
  fotoAntes.push({ ...c, antes });
  const calls = futuras.filter((m) => m.ownerId === c.id).length;
  console.log(`\n  ${c.nome} · ${c.cargo}/${c.funcao}${c.senior ? " · sênior" : ""} · id ${c.id.slice(0, 8)}`);
  console.log(`    hoje:   ${antes.regras.length} regra(s), ${antes.excecoes.length} exceção(ões), ${calls} call(s) futura(s)`);
  for (let dia = 0; dia <= 6; dia += 1) console.log(`      ${DIAS[dia]} ${escrever(porDia(antes.regras, dia))}`);
  console.log(`    depois: 7 regra(s), uma por dia, 00:00-24:00`);
}

console.log(`\nCalls futuras no CRM: ${futuras.length} — NENHUMA é tocada (disponibilidade e call são tabelas separadas).`);

if (!APLICAR) {
  console.log("\nO que vai acontecer:");
  console.log("  agenda_regras      a grade de cada closer vira 7 linhas de 00:00-24:00");
  console.log("  agenda_excecoes    intacta (hoje está vazia)");
  console.log("  meetings           intacta");
  console.log("  agenda_historico   7 linhas por closer, com o retrato de antes — o closer desfaz pela própria Agenda");
  console.log("  backups-local/     a grade de todos, para `--repor`");
  console.log("\nPara gravar: node scripts/abrir-agenda-24h.mjs --aplicar\n");
  process.exit(0);
}

// --------------------------------------------------------------------- backup
const PASTA = join("backups-local");
mkdirSync(PASTA, { recursive: true });
const selo = new Date().toISOString().replace(/[:.]/g, "-");
const arquivo = join(PASTA, `agenda-antes-de-abrir-${selo}.json`);
writeFileSync(arquivo, JSON.stringify({
  quando: agora(),
  motivo: "24h/7 dias em todo closer ativo, decidido em 08/12",
  closers: fotoAntes,
  callsFuturas: futuras.map((m) => ({ id: m.id, start: m.start, ownerId: m.ownerId, duration: m.duration, status: m.status })),
}, null, 2), "utf8");
console.log(`\nbackup: ${arquivo}`);
console.log(`para voltar: node scripts/abrir-agenda-24h.mjs --repor=${arquivo}`);

// --------------------------------------------------------------------- gravar
console.log("\nGravando:");
for (const c of fotoAntes) {
  for (let dia = 0; dia <= 6; dia += 1) {
    const antes = porDia(c.antes.regras, dia);
    if (jaAberto(antes)) continue;   // já estava aberto: escrever de novo só cobra no D1

    /* A linha de histórico e a reescrita do dia vão NO MESMO `--command`: o
       wrangler manda isso como um batch do D1, então ou o closer tem o dia
       aberto E o caminho de volta, ou não tem nenhum dos dois. Histórico que
       não bate com o banco é pior do que histórico nenhum. */
    const retrato = JSON.stringify({
      dia, data: instante.slice(0, 10),
      regras: antes,
      /* As exceções daquele dia da semana não entram: o retrato do histórico é
         de UMA data, e aqui o gesto é semanal. Hoje a tabela está vazia, e o
         `--repor` do arquivo cobre o caso de ela não estar. */
      excecoes: [],
    });
    const comandos = [
      `INSERT INTO agenda_historico (id,member_id,membro_nome,ator_id,ator_nome,acao,resumo,dia,data,antes,criado_em) VALUES (${cita(uuid())},${cita(c.id)},${cita(c.nome)},${cita("script")},${cita("Abertura 24h (script)")},${cita("liberar")},${cita(`Abriu 00:00–24:00 · toda ${DIAS_LONGOS[dia]} (era ${escrever(antes)})`)},${dia},${cita(instante.slice(0, 10))},${cita(retrato)},${cita(agora())})`,
      `DELETE FROM agenda_regras WHERE member_id = ${cita(c.id)} AND dia = ${dia}`,
      `INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (${cita(uuid())},${cita(c.id)},${dia},'00:00','24:00',${cita(agora())})`,
    ];
    d1(comandos.join("; "));
  }
  ok(`${c.nome}: 7 dias abertos`);
}

// ------------------------------------------------------------------- conferir
console.log("\nDepois:");
for (const c of fotoAntes) {
  const depois = gradeDe(c.id);
  const todosAbertos = [0, 1, 2, 3, 4, 5, 6].every((dia) => jaAberto(porDia(depois.regras, dia)));
  if (todosAbertos && depois.regras.length === 7) ok(`${c.nome} · 7 regras, 00:00-24:00 nos sete dias`);
  else falha(`${c.nome}: ${depois.regras.length} regra(s) — ${JSON.stringify(depois.regras)}`);

  const linhas = Number(d1(`SELECT COUNT(*) AS n FROM agenda_historico WHERE member_id = ${cita(c.id)} AND ator_id = 'script'`)[0]?.n ?? 0);
  if (linhas) ok(`  e ${linhas} linha(s) no histórico da Agenda, com o retrato de antes — ele desfaz sozinho`);
  else falha(`${c.nome}: nenhuma linha de histórico — não há caminho de volta pela tela`);
}

// As calls futuras seguem lá, com o mesmo dono e o mesmo horário.
const depoisDoDoc = documento();
const aindaFuturas = (depoisDoDoc.meetings ?? []).filter((m) => m.start > instante && m.status !== "Cancelada");
if (aindaFuturas.length === futuras.length) ok(`\nas ${futuras.length} call(s) futura(s) seguem intactas`);
else falha(`as calls futuras mudaram: eram ${futuras.length}, são ${aindaFuturas.length}`);

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s). O backup está em ${arquivo}`); process.exitCode = 1; }
else console.log(`Agenda aberta. Para voltar: node scripts/abrir-agenda-24h.mjs --repor=${arquivo}`);
}
