// O botão No-show de ponta a ponta, no CRM PUBLICADO.
//
//   node scripts/teste-no-show.mjs --base=https://nexo-crm.nexoborba.workers.dev
//
// O caminho inteiro, com gente de verdade do outro lado das permissões:
//
//   1. o SDR de auditoria marca uma call para o closer de auditoria;
//   2. o horário fica OCUPADO para quem vai marcar a próxima;
//   3. o closer marca no-show;
//   4. a call fica `No-show` e NÃO desaparece;
//   5. o lead sai de "Call agendada" e vai para "Marcando call";
//   6. o horário volta a ficar LIVRE — é o mesmo mecanismo da call cancelada;
//   7. o histórico do lead diz quem marcou e a que horas era a call;
//   8. o Desempenho conta o no-show e a taxa, para o closer e para o SDR;
//   9. um closer que não é o da call é RECUSADO;
//  10. o desfazer repõe a call e a etapa;
//  11. e, depois de desfazer, a segunda marcação funciona de novo.
//
// Tudo numa conta de auditoria, com `try/finally`: o lead de teste e as faixas
// de agenda saem no fim aconteça o que acontecer, e o `limpar-sobras-de-teste`
// roda depois como segunda rede — em 08/12 a limpeza de um teste morreu num
// erro do D1 e deixou contato de teste na tela de Leads da equipe.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const OPERACAO = "Mentoria AdsBorba";
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const NOME = `No-show de auditoria ${Date.now().toString().slice(-4)}`;

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

/** Entra com uma das contas de auditoria e devolve o cookie dela. */
async function entrar(email, senha) {
  const r = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email, password: senha }),
  });
  if (!r.ok) throw new Error(`login de ${email} falhou: ${r.status}`);
  return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
}

const ler = async (cookie) => (await fetch(`${BASE}/api/crm`, { headers: { cookie } })).json();

/** Manda um comando, com a revisão que o CRM acabou de dar (revisão otimista). */
async function comando(cookie, type, payload) {
  const { revision } = await ler(cookie);
  const r = await fetch(`${BASE}/api/crm`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
    body: JSON.stringify({ type, payload, revision }),
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}

console.log(`No-show ponta a ponta em ${BASE}\n`);

await comContasDeAuditoria(async (vars) => {
  let dealId = "";
  let closerId = "";
  try {
    const sdr = await entrar(vars.AUDIT_SDR_EMAIL, vars.AUDIT_SDR_SENHA);
    /* O Desempenho é a tela em que uma pessoa vê o número das outras, e quem
       abre é a gestão: lido com a conta de SDR ele responde 403, e o teste
       acusaria "o closer não apareceu" sobre uma resposta de erro. */
    const dono = await entrar(vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);
    const closer = await entrar(vars.AUDIT_CLOSER_EMAIL, vars.AUDIT_CLOSER_SENHA);
    const closer2 = await entrar(vars.AUDIT_CLOSER2_EMAIL, vars.AUDIT_CLOSER2_SENHA);

    const doc = await ler(sdr);
    const eu = doc.state.members.find((m) => m.email === vars.AUDIT_CLOSER_EMAIL);
    const outro = doc.state.members.find((m) => m.email === vars.AUDIT_CLOSER2_EMAIL);
    if (!eu || !outro) { falha("não achei os closers de auditoria no documento"); return; }
    closerId = eu.id;

    // ------------------------------------------------- o lead e a call
    console.log("Montando o cenário:");
    const criado = await comando(sdr, "lead.save", {
      project: OPERACAO, name: NOME, phone: "11988770000", source: "WhatsApp", stage: "conversation",
    });
    if (!criado.state) { falha(`não deu para criar o lead: ${criado.error || criado.status}`); return; }
    const lead = criado.state.deals.find((d) => criado.state.contacts.some((c) => c.id === d.contactId && c.name === NOME));
    if (!lead) { falha("o lead criado não voltou no estado"); return; }
    dealId = lead.id;
    ok(`lead criado · ${dealId.slice(0, 8)}`);

    /* A call é marcada no FUTURO (o comando exige), e o no-show é marcado
       antes dela acontecer: o caso do botão sem destaque, que é o mais
       estreito — o destaque depois da hora é só uma classe de CSS. */
    const daquiAUmaHora = new Date(Date.now() + 65 * 60_000).toISOString();
    const marcada = await comando(sdr, "meeting.save", {
      dealId, ownerId: closerId, start: daquiAUmaHora, duration: 60, title: "Call de auditoria",
    });
    if (!marcada.state) { falha(`não deu para marcar a call: ${marcada.error || marcada.status}`); return; }
    const call = marcada.state.meetings.find((m) => m.dealId === dealId);
    if (!call) { falha("a call não voltou no estado"); return; }
    ok(`call marcada para ${daquiAUmaHora} com o closer de auditoria`);

    const depoisDeMarcar = marcada.state.deals.find((d) => d.id === dealId);
    if (depoisDeMarcar.stage === "scheduled") ok("o lead está em Call agendada");
    else falha(`o lead ficou em "${depoisDeMarcar.stage}", esperava scheduled`);

    const ocupado = (st) => (st.ocupacao ?? []).some((o) => o.ownerId === closerId && o.start === daquiAUmaHora);
    if (ocupado(marcada.state)) ok("o horário está OCUPADO para quem for marcar a próxima call");
    else falha("o horário não apareceu como ocupado");

    // ------------------------------------------------- quem não pode
    console.log("\nPermissão:");
    const recusado = await comando(closer2, "call.noshow", { dealId });
    if (recusado.status >= 400) ok(`um closer que não é o da call é recusado: "${String(recusado.error).slice(0, 60)}"`);
    else falha("um closer de fora conseguiu marcar o no-show");

    // ------------------------------------------------- o no-show
    console.log("\nO closer marca o no-show:");
    const r = await comando(closer, "call.noshow", { dealId });
    if (!r.state) { falha(`o no-show não passou: ${r.error || r.status}`); return; }

    const callDepois = r.state.meetings.find((m) => m.id === call.id);
    if (callDepois) ok("a call continua existindo");
    else falha("a call DESAPARECEU: ela tinha de ficar no histórico");
    if (callDepois?.status === "No-show") ok('a call ficou com status "No-show"');
    else falha(`a call ficou "${callDepois?.status}", esperava No-show`);

    const leadDepois = r.state.deals.find((d) => d.id === dealId);
    if (leadDepois?.stage === "booking") ok("o lead saiu de Call agendada e foi para Marcando call");
    else falha(`o lead ficou em "${leadDepois?.stage}", esperava booking`);

    if (leadDepois?.noShow?.porId === closerId) ok(`o registro guarda quem marcou (${leadDepois.noShow.porNome})`);
    else falha(`o registro não guardou quem marcou: ${JSON.stringify(leadDepois?.noShow)}`);
    if (leadDepois?.noShow?.stageAntes === "scheduled") ok("e a etapa de onde ele saiu, para o desfazer repor");
    else falha(`stageAntes é "${leadDepois?.noShow?.stageAntes}"`);

    if (!ocupado(r.state)) ok("o horário voltou a ficar LIVRE para o SDR marcar outra pessoa");
    else falha("o horário continuou ocupado depois do no-show");

    const linha = (leadDepois?.history ?? [])[0];
    if (/No-show na call das \d{2}:\d{2}/.test(linha?.text || "")) ok(`o histórico diz: "${linha.text.slice(0, 72)}"`);
    else falha(`o histórico não registrou o no-show: "${linha?.text}"`);

    // O aviso do SDR volta no corpo da resposta da rota.
    const aviso = r.avisoDoNoShow;
    if (aviso) ok(`o aviso do SDR foi tentado: ${aviso.enviado ? "entregue" : `não saiu (${aviso.motivo})`}`);
    else falha("a rota não reportou a tentativa de aviso ao SDR");

    // ------------------------------------------------- o Desempenho
    console.log("\nO Desempenho:");
    /* A JANELA PEGA TRÊS DIAS, e não só hoje. A call é marcada "daqui a uma
       hora", e perto da meia-noite UTC isso cai no dia seguinte: a contagem do
       closer é pela hora da CALL, então uma janela de um dia só deixaria o
       no-show de fora sem nada estar errado no CRM. */
    const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const desemp = await (await fetch(`${BASE}/api/desempenho?de=${dia(-1)}&ate=${dia(1)}&operacao=${encodeURIComponent(OPERACAO)}`, { headers: { cookie: dono } })).json();
    if (desemp.error) falha(`/api/desempenho respondeu: ${desemp.error}`);
    const linhaCloser = (desemp.closers ?? []).find((c) => c.id === closerId);
    if (linhaCloser?.noShow >= 1) ok(`o closer aparece com ${linhaCloser.noShow} no-show e taxa de ${linhaCloser.taxaNoShow}%`);
    else falha(`o closer não apareceu com no-show: ${JSON.stringify(linhaCloser)}`);
    if (linhaCloser && linhaCloser.callsFeitas === 0) ok("e com ZERO call feita: no-show não conta como call feita");
    else falha(`callsFeitas do closer: ${linhaCloser?.callsFeitas}`);
    const sdrId = leadDepois?.sdrId;
    const linhaSdr = (desemp.sdrs ?? []).find((x) => x.id === sdrId);
    if (linhaSdr?.noShow >= 1) ok(`o SDR aparece com ${linhaSdr.noShow} no-show e taxa de ${linhaSdr.taxaNoShow}%`);
    else falha(`o SDR não apareceu com no-show: ${JSON.stringify(linhaSdr)}`);

    // ------------------------------------------------- desfazer
    console.log("\nDesfazer:");
    const voltou = await comando(closer, "call.noshow.desfazer", { dealId });
    if (!voltou.state) { falha(`o desfazer não passou: ${voltou.error || voltou.status}`); return; }
    const callVolta = voltou.state.meetings.find((m) => m.id === call.id);
    const leadVolta = voltou.state.deals.find((d) => d.id === dealId);
    if (callVolta?.status === "Agendada") ok("a call voltou a ser Agendada");
    else falha(`a call ficou "${callVolta?.status}"`);
    if (leadVolta?.stage === "scheduled") ok("o lead voltou para Call agendada");
    else falha(`o lead ficou em "${leadVolta?.stage}"`);
    if (!leadVolta?.noShow) ok("o registro do no-show saiu");
    else falha("o registro do no-show continuou no lead");
    if (ocupado(voltou.state)) ok("e o horário voltou a ficar ocupado");
    else falha("o horário não voltou a ficar ocupado");

    // ------------------------------------------------- e de novo
    const denovo = await comando(closer, "call.noshow", { dealId });
    if (denovo.state?.deals.find((d) => d.id === dealId)?.noShow) ok("depois de desfazer, dá para marcar de novo");
    else falha(`a segunda marcação falhou: ${denovo.error || denovo.status}`);
  } finally {
    // ---------------------------------------------------------- limpeza
    console.log("\nLimpeza:");
    try {
      if (dealId) {
        /* Direto no banco: `lead.apagar` é só do dono e exige o card na
           lixeira. O documento é reescrito DENTRO do banco com `json_remove` —
           ele tem meio megabyte e não cabe em `--command`. */
        const doc = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
        const iCall = (doc.meetings ?? []).map((m, i) => ({ i, m })).filter((x) => x.m.dealId === dealId).map((x) => x.i);
        const iDeal = (doc.deals ?? []).findIndex((d) => d.id === dealId);
        const contato = (doc.deals ?? [])[iDeal]?.contactId;
        const iContato = (doc.contacts ?? []).findIndex((c) => c.id === contato);
        const iTarefa = (doc.tasks ?? []).map((t, i) => ({ i, t })).filter((x) => x.t.dealId === dealId).map((x) => x.i);
        const caminhos = [
          ...iCall.sort((a, b) => b - a).map((i) => `'$.meetings[${i}]'`),
          ...iTarefa.sort((a, b) => b - a).map((i) => `'$.tasks[${i}]'`),
          ...(iDeal >= 0 ? [`'$.deals[${iDeal}]'`] : []),
          ...(iContato >= 0 ? [`'$.contacts[${iContato}]'`] : []),
        ];
        if (caminhos.length) {
          const expr = caminhos.reduce((dentro, c) => `json_remove(${dentro}, ${c})`, "data");
          d1(`UPDATE crm_workspaces SET data = ${expr} WHERE id = 'main'`);
        }
        const sobrou = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data)
          .contacts.some((c) => c.name === NOME);
        if (sobrou) falha(`o contato "${NOME}" ficou no documento`);
        else ok(`lead, call e contato de teste fora (${caminhos.length} registro(s))`);
      }
      if (dealId) {
        // A tabela guarda `deal_id`, e não o id do closer.
        d1(`DELETE FROM agenda_lembretes WHERE deal_id = ${cita(dealId)}`);
        ok("bilhete de lembrete da call de teste apagado");
      }
    } catch (e) {
      falha(`limpeza: ${String(e.message).slice(0, 160)} — rode node scripts/limpar-sobras-de-teste.mjs --aplicar`);
    }
  }
});

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log("O no-show funciona de ponta a ponta no publicado.");
