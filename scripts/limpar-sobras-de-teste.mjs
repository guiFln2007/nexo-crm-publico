// O que um teste deixou para trás no CRM de produção.
//
//   node scripts/limpar-sobras-de-teste.mjs              o que existe
//   node scripts/limpar-sobras-de-teste.mjs --aplicar    apaga
//
// Existe porque a limpeza de um teste PODE FALHAR, e falha de limpeza não
// derruba o teste: ele já terminou. Em 08/12 o `teste-agenda-madrugada`
// terminou com tudo verde e a limpeza morreu num erro do D1 ("internal error"
// da API da Cloudflare, que hoje apareceu três vezes em chamadas diferentes).
// O resultado foram três contatos "Madrugada de auditoria NNNN" na tela de
// Leads da equipe, e as seis contas de auditoria ainda com acesso ao CRM de
// verdade — exatamente o que aconteceu em 24/11 e deu origem ao
// `com-auditoria.mjs`.
//
// O `com-auditoria.mjs` cobre o caminho das CONTAS (`--apagar` no `finally`,
// e no Ctrl+C). O que faltava era a varredura do DOCUMENTO: contato, card e
// call que os testes criam com nome próprio e que o limpador das contas não
// reconhece, porque não casam com nenhum padrão de lead de teste.
//
// Rodar depois de qualquer teste contra produção, e principalmente quando a
// linha "limpeza" sair como FALHOU.
//
// O documento é reescrito DENTRO do banco com `json_remove`: ele tem meio
// megabyte e não cabe em `--command` (ENAMETOOLONG no Windows) nem em
// `--file` (SQLITE_TOOBIG).
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const APLICAR = process.argv.includes("--aplicar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

/* Os nomes que os testes dão ao que criam. Prefixo, não nome exato: cada
   rodada sorteia um número no fim ("Madrugada de auditoria 8028"). */
const PREFIXOS = ["Madrugada de auditoria", "Pipeline de auditoria", "Auditoria Acesso", "Auditoria Reset", "No-show de auditoria", "Lead de exemplo (teste)"];

const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); process.exitCode = 1; };

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

const documento = () => JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
const ehDeTeste = (nome) => PREFIXOS.some((p) => String(nome ?? "").startsWith(p));

/**
 * Os caminhos json a remover, calculados SOBRE O DOCUMENTO JÁ LIDO.
 *
 * A primeira versão perguntava ao banco com quatro subconsultas `json_each`
 * aninhadas por nome, e isso derrubou o D1 na primeira tentativa: "D1 DB is
 * overloaded. Too many resources consumed within a 10 second window" — a mesma
 * sobrecarga que tirou o CRM do ar em 20/11. O documento tem meio megabyte, e
 * varrê-lo quatro vezes por contato é trabalho que não precisa existir: ele já
 * está em memória aqui.
 *
 * Então UMA leitura e UMA escrita: os índices saem em JavaScript e o
 * `json_remove` encadeado recorta tudo num `UPDATE` só. Índices em ordem
 * DECRESCENTE dentro de cada lista — tirar o de cima primeiro não desloca os
 * de baixo.
 */
function caminhosParaApagar(st, nomes) {
  const alvos = new Set(nomes);
  const contatos = (st.contacts ?? []).map((c, i) => ({ i, id: c.id, nome: c.name }))
    .filter((c) => alvos.has(c.nome));
  const idsDeContato = new Set(contatos.map((c) => c.id));
  const deals = (st.deals ?? []).map((d, i) => ({ i, id: d.id, contactId: d.contactId }))
    .filter((d) => idsDeContato.has(d.contactId));
  const idsDeDeal = new Set(deals.map((d) => d.id));
  const calls = (st.meetings ?? []).map((m, i) => ({ i, id: m.id, dealId: m.dealId }))
    .filter((m) => idsDeDeal.has(m.dealId));
  const decrescente = (a, b) => b.i - a.i;
  return {
    caminhos: [
      ...calls.sort(decrescente).map((m) => `'$.meetings[${m.i}]'`),
      ...deals.sort(decrescente).map((d) => `'$.deals[${d.i}]'`),
      ...contatos.sort(decrescente).map((c) => `'$.contacts[${c.i}]'`),
    ],
    idsDeCall: calls.map((m) => m.id),
    resumo: { contatos: contatos.length, cards: deals.length, calls: calls.length },
  };
}

console.log(APLICAR ? "APLICANDO\n" : "VARREDURA — nada será apagado\n");

const st = documento();

// ------------------------------------------------------------------- contas
const contas = d1("SELECT email FROM users WHERE email LIKE '%@nexo.local'").map((u) => u.email);
console.log("Contas de auditoria com acesso ao CRM:");
if (!contas.length) ok("nenhuma");
else {
  for (const e of contas) console.log(`  ACHEI  ${e}`);
  console.log("  -> apague com: node scripts/contas-auditoria.mjs --apagar");
}

// ------------------------------------------------------------------ membros
const membros = (st.members ?? []).filter((m) => /@nexo\.local$/i.test(m.email ?? "") || ehDeTeste(m.name));
console.log("\nMembros de teste no documento:");
if (!membros.length) ok("nenhum");
else for (const m of membros) console.log(`  ACHEI  ${m.name} <${m.email || "(sem e-mail)"}> ativo=${m.active !== false}`);

// ----------------------------------------------------------------- contatos
const contatos = [...new Set((st.contacts ?? []).filter((c) => ehDeTeste(c.name)).map((c) => c.name))];
console.log("\nContatos de teste no documento:");
if (!contatos.length) ok("nenhum");
else for (const n of contatos) console.log(`  ACHEI  ${n}`);

// ------------------------------------------------- regras de agenda órfãs
const idsDaEquipe = new Set((st.members ?? []).map((m) => m.id));
const orfas = d1("SELECT member_id, COUNT(*) AS n FROM agenda_regras GROUP BY member_id")
  .filter((r) => !idsDaEquipe.has(r.member_id));
console.log("\nRegras de agenda de quem não está na equipe:");
if (!orfas.length) ok("nenhuma");
else for (const r of orfas) console.log(`  ACHEI  ${r.member_id.slice(0, 8)} com ${r.n} regra(s)`);

if (!APLICAR) {
  const total = contatos.length + orfas.length;
  console.log(total || contas.length || membros.length
    ? "\nPara apagar: node scripts/limpar-sobras-de-teste.mjs --aplicar\n"
    : "\nNada a limpar.\n");
  process.exit(0);
}

// ------------------------------------------------------------------- apagar
console.log("\nApagando:");
const {caminhos, idsDeCall, resumo} = caminhosParaApagar(st, contatos);
if (caminhos.length) {
  /* Um UPDATE só: o documento é reescrito DENTRO do banco, e a substituição
     vale sobre o que estiver gravado no instante da escrita. */
  const expressao = caminhos.reduce((dentro, caminho) => `json_remove(${dentro}, ${caminho})`, "data");
  d1(`UPDATE crm_workspaces SET data = ${expressao} WHERE id = 'main'`);
  for (const id of idsDeCall) d1(`DELETE FROM agenda_lembretes WHERE meeting_id = ${cita(id)}`);
  // A conferência é uma SEGUNDA leitura do banco, e não a contagem daqui.
  const sobrou = [...new Set((documento().contacts ?? []).map((c) => c.name).filter((n) => contatos.includes(n)))];
  if (sobrou.length) falha(`ainda no documento: ${sobrou.join(", ")}`);
  else ok(`${resumo.contatos} contato(s), ${resumo.cards} card(s) e ${resumo.calls} call(s) de teste fora`);
} else ok("nada a apagar no documento");

for (const r of orfas) {
  d1(`DELETE FROM agenda_regras WHERE member_id = ${cita(r.member_id)}; DELETE FROM agenda_excecoes WHERE member_id = ${cita(r.member_id)}`);
  ok(`${r.member_id.slice(0, 8)}: ${r.n} regra(s) de agenda órfã(s) fora`);
}

if (contas.length) console.log("\nAS CONTAS CONTINUAM DE PÉ: node scripts/contas-auditoria.mjs --apagar");
console.log("");
