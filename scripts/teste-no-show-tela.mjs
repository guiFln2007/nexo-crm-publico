// O no-show NA TELA do CRM publicado, no desktop e no celular.
//
//   node scripts/teste-no-show-tela.mjs --base=https://...
//
// `teste-no-show.mjs` prova a regra pela API. Este prova que ela chegou à
// tela: botão 200 na resposta não é botão na tela, e em 01/12 um SDR passou o
// dia com dois defeitos já corrigidos no ar porque o HTML velho continuava
// apontando para os chunks velhos.
//
// O que ele confere:
//
//   1. no card de "Call agendada" existe o botão No-show;
//   2. ele tem DESTAQUE quando a call já passou, e não tem quando é futura;
//   3. clicar pede confirmação, e confirmar põe a etiqueta No-show no card
//      junto dos botões Remarcar e Desfazer;
//   4. "Remarcar" abre o modal de agendar com os horários do closer — a mesma
//      fonte da Agenda;
//   5. no CELULAR (390px, WebKit) o caminho é o menu dos três pontinhos, que é
//      onde o item tem de estar: ali o card não mostra os botões de baixo.
import { chromium, devices, webkit } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const OPERACAO = "Mentoria AdsBorba";
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

async function entrar(email, senha) {
  const r = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email, password: senha }),
  });
  if (!r.ok) throw new Error(`login de ${email} falhou: ${r.status}`);
  return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
}
const ler = async (cookie) => (await fetch(`${BASE}/api/crm`, { headers: { cookie } })).json();
async function comando(cookie, type, payload) {
  const { revision } = await ler(cookie);
  const r = await fetch(`${BASE}/api/crm`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
    body: JSON.stringify({ type, payload, revision }),
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}

/** Apaga um lead de teste pelo NOME, direto no documento. */
function apagarLead(nome) {
  const doc = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
  const contato = (doc.contacts ?? []).find((c) => c.name === nome);
  if (!contato) return 0;
  const deals = (doc.deals ?? []).map((d, i) => ({ i, d })).filter((x) => x.d.contactId === contato.id);
  const ids = new Set(deals.map((x) => x.d.id));
  const calls = (doc.meetings ?? []).map((m, i) => ({ i, m })).filter((x) => ids.has(x.m.dealId)).map((x) => x.i);
  const tarefas = (doc.tasks ?? []).map((t, i) => ({ i, t })).filter((x) => ids.has(x.t.dealId)).map((x) => x.i);
  const iContato = (doc.contacts ?? []).indexOf(contato);
  const caminhos = [
    ...calls.sort((a, b) => b - a).map((i) => `'$.meetings[${i}]'`),
    ...tarefas.sort((a, b) => b - a).map((i) => `'$.tasks[${i}]'`),
    ...deals.map((x) => x.i).sort((a, b) => b - a).map((i) => `'$.deals[${i}]'`),
    `'$.contacts[${iContato}]'`,
  ];
  const expr = caminhos.reduce((dentro, c) => `json_remove(${dentro}, ${c})`, "data");
  d1(`UPDATE crm_workspaces SET data = ${expr} WHERE id = 'main'`);
  for (const id of ids) d1(`DELETE FROM agenda_lembretes WHERE deal_id = ${cita(id)}`);
  return caminhos.length;
}

/**
 * Marca como vista a tela cheia de "Ativar avisos".
 *
 * Ela abre em TODO celular novo e cobre o CRM inteiro até alguém tocar em
 * Entendi — é de propósito, foi o que fez os aparelhos assinarem o aviso de
 * venda. Sem isto o toque no hambúrguer acha o botão, vê que ele está visível
 * e espera 40 segundos por ele parar de estar coberto: foi onde a primeira
 * versão deste teste travou no 390.
 */
async function calarFaixas(ctx) {
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('nexo-ativacao-vista', new Date().toISOString());
      localStorage.setItem('nexo-convite-push-nao', '2');
      localStorage.setItem('nexo-aviso-call', '0');
    } catch { /* navegador sem armazenamento */ }
  });
}

/** Toque no celular, clique no desktop — é o que `acionar` faz nos outros testes. */
const acionar = async (p, loc, toque) => (toque ? loc.tap() : loc.click());

/**
 * Vai para uma tela do CRM.
 *
 * No celular a navegação mora numa GAVETA, e sem abri-la o botão da tela não
 * existe no DOM: foi onde a primeira versão deste teste travou 40 segundos
 * esperando um "Pipeline" que nunca ia aparecer. O rótulo é o do menu, e é
 * "Pipeline de vendas" — não "Pipeline".
 */
async function irPara(p, rotulo, toque) {
  const gaveta = p.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) { await acionar(p, gaveta.first(), toque); await dormir(700); }
  await acionar(p, p.getByRole("button", { name: rotulo, exact: true }).first(), toque);
  await dormir(1600);
  const fundo = p.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().tap().catch(() => null);
  await dormir(1400);
}

const TELAS = [
  { nome: "1440", motor: chromium, toque: false, perfil: { viewport: { width: 1440, height: 900 } } },
  { nome: "390", motor: webkit, toque: true, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
].filter((t) => !SO || t.nome === SO);

console.log(`No-show na tela de ${BASE}\n`);

await comContasDeAuditoria(async (vars) => {
  const nomes = [];
  let closerId = "";
  try {
    const sdr = await entrar(vars.AUDIT_SDR_EMAIL, vars.AUDIT_SDR_SENHA);
    const doc = await ler(sdr);
    const closer = doc.state.members.find((m) => m.email === vars.AUDIT_CLOSER_EMAIL);
    if (!closer) { falha("não achei o closer de auditoria"); return; }
    closerId = closer.id;

    /* A AGENDA DO CLOSER DE AUDITORIA, ABERTA.
       A conta de auditoria nasce por SQL direto, e não pela rota, então ela
       não passa por `abrirAgendaSeVazia`: sem isto ela fica com zero regra e o
       modal de "Remarcar" abre sem horário nenhum — corretamente, porque não
       há disponibilidade. Era o teste que montava o cenário pela metade. */
    d1([
      `DELETE FROM agenda_regras WHERE member_id = ${cita(closer.id)}`,
      ...[0, 1, 2, 3, 4, 5, 6].map((dia) =>
        `INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (${cita(crypto.randomUUID())},${cita(closer.id)},${dia},'00:00','24:00',${cita(new Date().toISOString())})`),
    ].join("; "));
    ok("agenda do closer de auditoria aberta (24h nos sete dias)");

    for (const t of TELAS) {
      console.log(`\n--- ${t.nome} ---`);
      /* Um lead por tela, com nome próprio: as duas telas rodam na mesma
         rodada, e em 08/12 dois testes falharam porque a segunda herdava o
         cenário da primeira. */
      const NOME = `No-show de auditoria tela ${t.nome} ${Date.now().toString().slice(-4)}`;
      nomes.push(NOME);

      const criado = await comando(sdr, "lead.save", { project: OPERACAO, name: NOME, phone: `1198877${t.nome}`, source: "WhatsApp", stage: "conversation" });
      const lead = criado.state?.deals.find((d) => criado.state.contacts.some((c) => c.id === d.contactId && c.name === NOME));
      if (!lead) { falha(`${t.nome}: não deu para criar o lead`); continue; }
      /* A call é marcada no futuro (o comando exige) e o relógio do navegador
         é empurrado para DEPOIS dela: é assim que se vê o destaque sem
         esperar uma hora. */
      const daquiAPouco = new Date(Date.now() + 20 * 60_000).toISOString();
      const m = await comando(sdr, "meeting.save", { dealId: lead.id, ownerId: closer.id, start: daquiAPouco, duration: 60, title: "Call de auditoria" });
      if (!m.state) { falha(`${t.nome}: não deu para marcar a call: ${m.error}`); continue; }

      const browser = await t.motor.launch();
      const erros = [];
      try {
        const ctx = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
        await calarFaixas(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(40_000);
        p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));

        await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
        await p.getByLabel(/e-mail/i).fill(vars.AUDIT_CLOSER_EMAIL);
        await p.getByLabel(/senha/i).first().fill(vars.AUDIT_CLOSER_SENHA);
        await p.getByRole("button", { name: /Entrar/i }).first().click();
        await dormir(4500);
        await irPara(p, "Pipeline de vendas", t.toque);
        await dormir(1500);

        const card = p.locator(".lead-card").filter({ hasText: NOME });
        if (!(await card.count())) { falha(`${t.nome}: o card do lead não apareceu no pipeline`); return; }
        ok(`${t.nome} o card está em Call agendada`);

        if (t.toque) {
          // ---------------------------------------- CELULAR: o menu
          /* No celular o card esconde os botões de baixo, e o caminho é o menu
             dos três pontinhos. Se o item não estiver ali, o closer no celular
             — que é como ele trabalha — não tem como marcar no-show. */
          await acionar(p, card.locator(".card-menu-botao").first(), t.toque);
          await dormir(900);
          const item = p.getByRole("menuitem", { name: /Marcar no-show/i });
          if (await item.count()) ok(`${t.nome} o menu do card tem "Marcar no-show"`);
          else { falha(`${t.nome} o menu do card NÃO tem o no-show: ${(await p.getByRole("menuitem").allInnerTexts()).join(" | ")}`); return; }
          await acionar(p, item.first(), t.toque);
          await dormir(1200);
        } else {
          // ---------------------------------------- DESKTOP: o botão
          const botao = card.locator(".card-no-show");
          if (await botao.count()) ok(`${t.nome} o botão No-show está no card`);
          else { falha(`${t.nome} o botão No-show não apareceu no card`); return; }

          const classes = (await botao.first().getAttribute("class")) || "";
          if (!classes.includes("passou")) ok(`${t.nome} sem destaque: a call ainda não aconteceu`);
          else falha(`${t.nome} o botão já veio destacado numa call futura (classe "${classes}")`);

          await acionar(p, botao.first(), t.toque);
          await dormir(1000);
        }

        // ------------------------------------------ a confirmação
        const confirmar = p.getByRole("button", { name: /Marcar no-show/i }).last();
        if (await confirmar.count()) ok(`${t.nome} pede confirmação antes de marcar`);
        else { falha(`${t.nome} marcou sem confirmar`); return; }
        await acionar(p, confirmar, t.toque);
        await dormir(5000);

        // ------------------------------------------ o resultado na tela
        const depois = p.locator(".lead-card").filter({ hasText: NOME });
        const etiqueta = depois.locator(".tag.no-show");
        if (await etiqueta.count()) ok(`${t.nome} a etiqueta no card: "${(await etiqueta.first().innerText()).trim()}"`);
        else falha(`${t.nome} a etiqueta No-show não apareceu no card`);

        if (await depois.locator(".card-remarcar").count()) ok(`${t.nome} o botão Remarcar está no card`);
        else falha(`${t.nome} o Remarcar não apareceu`);

        const desfazer = depois.locator(".no-show-acoes .text-btn");
        if (await desfazer.count()) ok(`${t.nome} e o Desfazer, com contagem: "${(await desfazer.first().innerText()).trim()}"`);
        else falha(`${t.nome} o Desfazer não apareceu`);

        // ------------------------------------------ Remarcar abre a agenda
        await acionar(p, depois.locator(".card-remarcar").first(), t.toque);
        await dormir(3000);
        /* O modal desenha a MINI AGENDA, e as pílulas dela são
           `.mini-agenda-slots .slot` — `.cal-slot` é a pílula da tela Agenda,
           que é outra coisa. Era por isso que este passo acusava "sem horário
           nenhum" com o modal cheio. A mini agenda tem dois desenhos (sete
           colunas no PC, uma tira de dias no celular) e o CSS esconde um; os
           dois ficam no HTML, então o que vale aqui é o total desenhado. */
        const horarios = await p.locator(".mini-agenda-slots .slot, .mini-agenda-slots-dia .slot").count();
        if (horarios > 0) ok(`${t.nome} o Remarcar abre o modal com ${horarios} horário(s) do closer — a mesma fonte da Agenda`);
        else falha(`${t.nome} o modal de remarcar abriu sem horário nenhum`);

        if (!erros.length) ok(`${t.nome} console sem erro`);
        else falha(`${t.nome} console: ${erros.join(" | ")}`);
      } finally {
        await browser.close();
      }
    }
  } finally {
    console.log("\nLimpeza:");
    try {
      // A conta de auditoria volta ao estado em que nasce: sem regra de agenda.
      if (closerId) { d1(`DELETE FROM agenda_regras WHERE member_id = ${cita(closerId)}`); ok("agenda do closer de auditoria removida"); }
    } catch (e) { falha(`limpeza da agenda: ${String(e.message).slice(0, 120)}`); }
    for (const nome of nomes) {
      try {
        const n = apagarLead(nome);
        ok(`${nome}: ${n} registro(s) fora`);
      } catch (e) {
        falha(`limpeza de "${nome}": ${String(e.message).slice(0, 120)} — rode node scripts/limpar-sobras-de-teste.mjs --aplicar`);
      }
    }
  }
});

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log("O no-show está na tela, no desktop e no celular.");
