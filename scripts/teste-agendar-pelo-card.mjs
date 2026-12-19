// Marcar call PELO CARD DO PIPELINE mostra a agenda do closer, e só ela.
//
// Em 02/12 o Gui liberou um horário à noite na agenda do Caio e o SDR não
// conseguiu marcar por ali. A tela parecia ter uma grade fixa de 09:00 a 18:00,
// "que não tem nada a ver com a agenda do closer". Eram três coisas:
//
//   1. a mini agenda do modal fazia a conta POR CONTA PRÓPRIA, de meia em meia
//      hora, enquanto as pílulas da Agenda andavam de hora em hora: o mesmo
//      closer oferecia horários diferentes em duas telas do mesmo CRM;
//   2. o modal aberto pelo card perguntava os horários da pessoa em `ownerId`,
//      que é o RESPONSÁVEL do card — quase sempre um SDR. Sem janela nenhuma,
//      a resposta era "nenhum horário aberto nesta semana" em toda semana,
//      com a agenda do closer cheia do outro lado;
//   3. o que parecia grade fixa "até 18:00" era a agenda de verdade: 09–12 e
//      14–19, e com call de uma hora o último começo possível é 18:00.
//
// E o horário da noite não aparecia porque tinha MEIA HORA: call de uma hora
// não cabe em meia hora, e nada na tela dizia isso.
//
// Este teste prova o caminho inteiro pelo card: o closer libera 22:30–23:30 e
// 04:00–07:00, o SDR abre o modal pelo card do pipeline e vê exatamente 22:30,
// 04:00, 05:00 e 06:00 — e nenhum 09:00–18:00 inventado.
//
//   node scripts/teste-agendar-pelo-card.mjs
//   node scripts/teste-agendar-pelo-card.mjs --so=390
import { chromium, devices, webkit } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

function d1(sql) {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const diaDaSemana = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const rotuloDia = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

/* O telefone é sorteado: fixo, ele bate no contato que a rodada anterior
   deixou e o cadastro volta "já existe um contato com esse telefone". */
const TEL = `1195554${String(Math.floor(Math.random() * 900) + 100)}`;
const NOME = `Pipeline de auditoria ${TEL.slice(-3)}`;

/** Apaga do documento o contato de teste, o card dele e a call marcada. */
function apagarLeadDeTeste(nome) {
  const r = d1(`SELECT
      (SELECT group_concat(c.key) FROM json_each(w.data,'$.contacts') c
        WHERE json_extract(c.value,'$.name') = ${cita(nome)}) AS contatos,
      (SELECT group_concat(d.key) FROM json_each(w.data,'$.deals') d
        WHERE json_extract(d.value,'$.contactId') IN (
          SELECT json_extract(c2.value,'$.id') FROM json_each(w.data,'$.contacts') c2
           WHERE json_extract(c2.value,'$.name') = ${cita(nome)})) AS deals,
      (SELECT group_concat(m.key) FROM json_each(w.data,'$.meetings') m
        WHERE json_extract(m.value,'$.dealId') IN (
          SELECT json_extract(d2.value,'$.id') FROM json_each(w.data,'$.deals') d2
           WHERE json_extract(d2.value,'$.contactId') IN (
             SELECT json_extract(c3.value,'$.id') FROM json_each(w.data,'$.contacts') c3
              WHERE json_extract(c3.value,'$.name') = ${cita(nome)}))) AS calls
     FROM crm_workspaces w WHERE w.id = 'main'`)[0] || {};
  // Decrescente: tirar o de cima não desloca os de baixo.
  const chaves = (v) => String(v || "").split(",").filter((x) => x !== "").map(Number).sort((a, b) => b - a);
  const recortes = [
    ...chaves(r.calls).map((k) => `'$.meetings[${k}]'`),
    ...chaves(r.deals).map((k) => `'$.deals[${k}]'`),
    ...chaves(r.contatos).map((k) => `'$.contacts[${k}]'`),
  ];
  if (recortes.length) {
    const expressao = recortes.reduce((dentro, caminho) => `json_remove(${dentro}, ${caminho})`, "data");
    d1(`UPDATE crm_workspaces SET data = ${expressao} WHERE id = 'main'`);
  }
  const sobrou = d1(`SELECT COUNT(*) AS n FROM json_each(
      (SELECT data FROM crm_workspaces WHERE id='main'), '$.contacts') c
     WHERE json_extract(c.value,'$.name') = ${cita(nome)}`)[0];
  return { removidos: recortes.length, sobrou: Number(sobrou?.n ?? 0) };
}

const TELAS = [
  { nome: "1440", motor: chromium, toque: false, perfil: { viewport: { width: 1440, height: 900 } } },
  { nome: "390", motor: webkit, toque: true, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
].filter((t) => !SO || t.nome === SO);

/* As duas faixas que o closer libera, as duas DESTA semana para caberem na
   primeira semana que a mini agenda mostra (ela abre em hoje..hoje+6). */
const NOITE = somaDias(hojeBr(), 1);
const MANHA = somaDias(hojeBr(), 2);

/**
 * Cala as faixas do topo ANTES de a página existir.
 *
 * No celular o CRM mostra duas faixas acima do cabeçalho: o convite para ligar
 * o aviso de venda (só em tela estreita) e, depois de um deploy, "Nova versão,
 * toque para atualizar". As duas ficam POR CIMA do hambúrguer do menu, e o
 * `tap()` do Playwright espera o elemento ficar acionável — ele achava o botão
 * e gastava os 40 segundos do timeout esperando parar de estar coberto.
 *
 * `nexo-convite-push-nao` com duas dispensas é o mesmo caminho de quem fechou o
 * convite duas vezes; o `addInitScript` roda antes de qualquer script da
 * página, então a faixa nunca é desenhada.
 */
async function calarFaixas(ctx) {
  await ctx.addInitScript(() => {
    try {
      /* A TELA CHEIA de "Ativar avisos" abre em TODO celular novo e cobre o CRM
         inteiro até alguém tocar em Entendi. Ela é de propósito (foi o que fez
         os aparelhos finalmente assinarem o aviso de venda), e o teste a marca
         como vista — como quem já passou por ela uma vez. Sem isto o toque no
         hambúrguer achava o botão e esperava 40 segundos por ele parar de estar
         coberto. */
      localStorage.setItem('nexo-ativacao-vista', new Date().toISOString());
      localStorage.setItem('nexo-convite-push-nao', '2');
      localStorage.setItem('nexo-aviso-call', '0');
    } catch { /* navegador sem armazenamento */ }
  });
}

async function acionar(p, loc, toque) {
  if (toque) { await loc.tap(); await dormir(200); return; }
  await loc.scrollIntoViewIfNeeded();
  await dormir(200);
  await loc.click();
}

async function entrar(p, vars, chave, toque) {
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await acionar(p, p.getByRole("button", { name: /^\s*entrar/i }).first(), toque);
    await p.waitForSelector(".app", { timeout: 60_000 });
  }
  await dormir(1500);
}

async function tela(p, rotulo, toque) {
  const gaveta = p.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) { await acionar(p, gaveta.first(), toque); await dormir(600); }
  await acionar(p, p.getByRole("button", { name: rotulo, exact: true }).first(), toque);
  await dormir(1400);
  const fundo = p.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().tap().catch(() => null);
  await dormir(1200);
}

async function irAoDia(p, data, toque) {
  await p.getByLabel("Visualização").selectOption("dia");
  await dormir(900);
  await acionar(p, p.getByRole("button", { name: "Hoje" }).first(), toque);
  await dormir(700);
  let atual = hojeBr();
  for (let i = 0; i < 20 && atual !== data; i += 1) {
    await acionar(p, p.getByRole("button", { name: "Próximo" }).first(), toque);
    await dormir(300);
    atual = somaDias(atual, 1);
  }
  await dormir(1400);
}

/** O closer libera uma faixa pela grade, do clique ao Salvar. */
async function liberar(p, tela_, { data, hora, fimEmMinutos }) {
  await irAoDia(p, data, tela_.toque);
  const bloco = p.locator(`.cal-bloco.editavel[data-dia="${data}"][data-hora="${hora}"]`);
  if (!(await bloco.count())) throw new Error(`não achei o quadrinho de ${hora} em ${data}`);
  await acionar(p, bloco.first(), tela_.toque);
  await dormir(900);
  const cartao = p.locator(".cal-cartao");
  if (!(await cartao.count())) throw new Error(`o clique em ${hora} não abriu o cartão`);
  const selects = cartao.locator(".cal-pilulas select");
  /* UM CLIQUE JÁ ABRE O TAMANHO DA CALL: é a primeira coisa que este teste
     confere, porque era meia hora e meia hora não recebe call nenhuma. */
  const fimPadrao = Number(await selects.nth(1).inputValue());
  const dePadrao = Number(await selects.nth(0).inputValue());
  if (fimPadrao - dePadrao !== 60) {
    throw new Error(`um clique abriu ${fimPadrao - dePadrao} min, e a call tem 60`);
  }
  await selects.nth(1).selectOption(String(fimEmMinutos));
  await dormir(400);
  await cartao.getByLabel("Repetição").selectOption("nao");
  await dormir(300);
  await acionar(p, cartao.getByRole("button", { name: /Salvar/ }).first(), tela_.toque);
  await dormir(2600);
}

await comContasDeAuditoria(async (vars) => {
  const equipe = d1("SELECT id, email, name FROM users WHERE email LIKE 'auditoria+%'");
  const closer = equipe.find((x) => x.email === "auditoria+closer@nexo.local");
  if (!closer) falha("contas de auditoria: não achei o closer de auditoria");

  for (const t of TELAS) {
    console.log(`\n--- ${t.nome} ---`);
    const browser = await t.motor.launch();
    const erros = [];
    try {
      // ------------------------------------------------- o closer libera duas
      const ctxC = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
      await calarFaixas(ctxC);
      const pc = await ctxC.newPage();
      pc.setDefaultTimeout(40_000);
      pc.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));
      await entrar(pc, vars, "AUDIT_CLOSER", t.toque);
      await tela(pc, "Agenda", t.toque);

      /* AS FAIXAS DA TELA ANTERIOR SAEM DAQUI.
         A limpeza do fim de cada tela apaga o LEAD, não a disponibilidade, e
         sem isto a segunda tela conferia o banco contra as faixas que a
         PRIMEIRA deixou — um "ok" sobre dado alheio.
         Isto não resolve o isolamento todo: rodando as duas telas na mesma
         rodada, o `liberar` do 390 ainda cai no cartão de detalhes em vez do de
         liberar (`.cal-pilulas select` não existe lá), e sozinho
         (`--so=390`) ele passa inteiro. Medido em 08/12: o closer de auditoria
         nasce com ZERO regra de agenda, então não é a semente de 24h que o
         atrapalha; o que sobra da primeira tela é outra coisa, ainda por achar.
         Fica anotado aqui porque o sintoma não é do CRM: as duas telas passam
         quando rodam separadas. */
      d1(`DELETE FROM agenda_excecoes WHERE member_id = ${cita(closer.id)} AND data IN (${cita(NOITE)}, ${cita(MANHA)})`);

      try {
        await liberar(pc, t, { data: NOITE, hora: "22:30", fimEmMinutos: 23 * 60 + 30 });
        ok(`${t.nome} um clique abre 60 min, e 22:30–23:30 salvou`);
      } catch (e) { falha(`${t.nome} liberar 22:30: ${e.message}`); }
      try {
        await liberar(pc, t, { data: MANHA, hora: "04:00", fimEmMinutos: 7 * 60 });
        ok(`${t.nome} 04:00–07:00 salvou`);
      } catch (e) { falha(`${t.nome} liberar 04:00: ${e.message}`); }

      const regras = d1(`SELECT data, inicio, fim FROM agenda_excecoes
                          WHERE member_id = ${cita(closer.id)} AND data IN (${cita(NOITE)}, ${cita(MANHA)})
                          ORDER BY data, inicio`);
      const vistos = regras.map((r) => `${r.data} ${r.inicio}-${r.fim}`);
      const esperado = [`${NOITE} 22:30-23:30`, `${MANHA} 04:00-07:00`];
      if (JSON.stringify(vistos) === JSON.stringify(esperado)) ok(`${t.nome} banco: ${vistos.join(" · ")}`);
      else falha(`${t.nome} banco diz ${JSON.stringify(vistos)}, esperava ${JSON.stringify(esperado)}`);

      await ctxC.close();

      // ------------------------------------- o SDR marca PELO CARD DO PIPELINE
      const ctxS = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
      await calarFaixas(ctxS);
      const ps = await ctxS.newPage();
      ps.setDefaultTimeout(40_000);
      ps.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));
      await entrar(ps, vars, "AUDIT_SDR", t.toque);

      const lead = await ps.evaluate(async ({ nome, tel }) => {
        const ler = await fetch("/api/crm", { credentials: "same-origin" });
        const { revision, actor } = await ler.json();
        const r = await fetch("/api/crm", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "lead.save", revision, payload: { name: nome, phone: tel, ownerId: actor.id, source: "Instagram" } }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
        const c = (j.state.contacts || []).find((x) => x.name === nome);
        return { id: ((j.state.deals || []).find((d) => d.contactId === c?.id) || {}).id || "" };
      }, { nome: NOME, tel: TEL });
      if (!lead.id) { falha(`${t.nome} não consegui cadastrar o lead`); await ctxS.close(); await browser.close(); continue; }

      /* O CAMINHO DO GUI: o card no pipeline, o botão "Agendar call" da ficha.
         Não é a tela Agenda — é justamente o caminho que não funcionava. */
      await ps.goto(`${BASE}/?lead=${lead.id}`, { waitUntil: "domcontentloaded" });
      await ps.waitForSelector(".app", { timeout: 60_000 });
      await dormir(2500);
      try {
        const abrir = ps.locator(".drawer").getByRole("button", { name: /Agendar call/ }).first();
        await acionar(ps, abrir, t.toque);
        await dormir(2000);
        const modal = ps.locator(".m-caixa, .modal").first();

        /* O CLOSER TEM DE SER ESCOLHIDO À MÃO: o padrão nunca pode ser o
           responsável do card, que é o SDR de auditoria. */
        const selectCloser = modal.locator('select[name="ownerId"]');
        if (await selectCloser.count()) {
          const padrao = await selectCloser.inputValue();
          if (padrao && padrao !== closer.id) {
            const quem = d1(`SELECT name FROM users WHERE id = ${cita(padrao)}`)[0];
            falha(`${t.nome} o modal já vinha com "${quem?.name || padrao}" como closer`);
          } else ok(`${t.nome} o modal abre sem closer escolhido`);
          await selectCloser.selectOption(closer.id);
          await dormir(3000);
        } else falha(`${t.nome} não achei o seletor de closer no modal`);

        /* OS HORÁRIOS DO MODAL, dia por dia. A mini agenda desenha sete
           colunas; a do dia certo é a que tem o rótulo dele. */
        const porDia = await ps.evaluate(() => {
          const fora = {};
          for (const col of document.querySelectorAll(".mini-agenda-dias .mini-agenda-dia")) {
            const rotulo = col.querySelector(".mini-agenda-cabeca span")?.textContent?.trim() || "";
            fora[rotulo] = [...col.querySelectorAll(".mini-agenda-slots .slot")].map((b) => b.textContent.trim());
          }
          return fora;
        });
        const daNoite = porDia[rotuloDia(NOITE)] || [];
        const daManha = porDia[rotuloDia(MANHA)] || [];
        if (JSON.stringify(daNoite) === JSON.stringify(["22:30"])) ok(`${t.nome} modal, ${rotuloDia(NOITE)}: 22:30`);
        else falha(`${t.nome} modal, ${rotuloDia(NOITE)}: ${JSON.stringify(daNoite)}, esperava ["22:30"]`);
        if (JSON.stringify(daManha) === JSON.stringify(["04:00", "05:00", "06:00"])) ok(`${t.nome} modal, ${rotuloDia(MANHA)}: 04:00, 05:00, 06:00`);
        else falha(`${t.nome} modal, ${rotuloDia(MANHA)}: ${JSON.stringify(daManha)}, esperava 04:00/05:00/06:00`);

        /* NENHUMA GRADE FIXA: o closer de auditoria não liberou nada entre
           09:00 e 18:00, então nada nesse intervalo pode aparecer. */
        const todos = Object.values(porDia).flat();
        const inventados = todos.filter((h) => h >= "08:00" && h <= "19:00");
        if (!inventados.length) ok(`${t.nome} nenhum horário de expediente inventado (${todos.length} no total)`);
        else falha(`${t.nome} apareceram horários que ninguém liberou: ${inventados.join(", ")}`);

        /* MARCAR 22:30, pelo caminho do aparelho.
           A mini agenda tem DOIS desenhos e o CSS esconde um deles: no PC são
           sete colunas (`.mini-agenda-dias`), no celular uma tira de dias mais
           os horários do dia escolhido (`.mini-agenda-slots-dia`). O escondido
           continua no HTML e continua CONTANDO: tentar por `count()` fazia o
           teste tocar numa pílula invisível e esperar os 40 segundos do
           timeout. Quem decide é `isVisible()`. */
        const naTira = ps.locator(".mini-agenda-tira .mini-agenda-chip", { hasText: rotuloDia(NOITE) }).first();
        if (await naTira.count() && await naTira.isVisible()) {
          await acionar(ps, naTira, t.toque);
          await dormir(900);
        }
        const naColuna = ps.locator(".mini-agenda-dias .mini-agenda-dia", { hasText: rotuloDia(NOITE) })
          .locator(".slot", { hasText: "22:30" }).first();
        const noDia = ps.locator(".mini-agenda-slots-dia .slot", { hasText: "22:30" }).first();
        const alvo = (await naColuna.count()) && (await naColuna.isVisible()) ? naColuna : noDia;
        if (!(await alvo.isVisible())) throw new Error("a pílula das 22:30 não está visível em nenhum dos dois desenhos");
        await acionar(ps, alvo, t.toque);
        await dormir(1000);
        /* O HORÁRIO ESCOLHIDO aparece escrito antes de salvar ("Call marcada
           para qui 03/12 · 22:30"). Conferir aqui separa duas falhas que
           chegavam como uma só: a pílula não pegou, ou o Agendar não pegou. */
        const escolhido = ps.locator(".horario-escolhido");
        if (!(await escolhido.count())) throw new Error("toquei em 22:30 e o modal não registrou o horário");
        const linha = (await escolhido.innerText()).replace(/\s+/g, " ");
        if (!linha.includes("22:30")) throw new Error(`o modal registrou "${linha}"`);
        ok(`${t.nome} horário escolhido no modal: ${linha}`);
        await acionar(ps, modal.getByRole("button", { name: /Agendar call/ }).first(), t.toque);
        await dormir(4000);

        const marcada = await ps.evaluate(async (dealId) => {
          const r = await fetch("/api/crm", { credentials: "same-origin" });
          const j = await r.json();
          const m = (j.state.meetings || []).find((x) => x.dealId === dealId);
          return m ? { start: m.start, duration: m.duration, ownerId: m.ownerId } : null;
        }, lead.id);
        if (!marcada) falha(`${t.nome} a call não foi gravada`);
        else {
          const br = new Date(Date.parse(marcada.start) - 3 * 3_600_000).toISOString();
          if (br.slice(0, 10) === NOITE && br.slice(11, 16) === "22:30" && marcada.ownerId === closer.id) {
            ok(`${t.nome} call das 22:30 em ${NOITE}, na agenda do closer certo (${marcada.duration} min)`);
          } else {
            falha(`${t.nome} a call caiu em ${br.slice(0, 10)} ${br.slice(11, 16)} para ${marcada.ownerId}`);
          }
          /* O E-MAIL DE CALL MARCADA. O endereço é `@nexo.local` e não vai ao
             Resend de propósito — o que se mede é que a mensagem ENTROU na
             fila com o nome do lead e o horário no assunto. */
          const fila = d1(`SELECT assunto, estado FROM email_fila
                            WHERE para = ${cita(closer.email)} AND tipo LIKE 'call%'
                            ORDER BY criado_em DESC LIMIT 3`);
          const doLead = fila.find((f) => String(f.assunto).includes(NOME) && String(f.assunto).includes("22:30"));
          if (doLead) ok(`${t.nome} e-mail de call marcada na fila: "${doLead.assunto}" (${doLead.estado})`);
          else falha(`${t.nome} não achei o e-mail de call marcada — fila tem ${JSON.stringify(fila.map((f) => f.assunto))}`);
        }
      } catch (e) { falha(`${t.nome} marcar pelo card: ${String(e.message).slice(0, 170)}`); }

      await ps.screenshot({ path: `auditoria-celular/card-${t.nome}.png` }).catch(() => {});
      await ctxS.close();
    } catch (e) {
      falha(`${t.nome}: ERRO ${String(e.message).slice(0, 180)}`);
    }
    await browser.close();
    try {
      const limpeza = apagarLeadDeTeste(NOME);
      if (limpeza.sobrou) falha(`${t.nome} limpeza: o contato "${NOME}" ficou no documento`);
      else ok(`${t.nome} limpeza: ${limpeza.removidos} registro(s) de teste fora`);
    } catch (e) { falha(`${t.nome} limpeza: ${String(e.message).slice(0, 140)}`); }
    const reais = erros.filter((m) => !/ResizeObserver|Script error/i.test(m));
    if (reais.length) falha(`${t.nome} console: ${reais.slice(0, 3).join(" | ")}`);
    else ok(`${t.nome} console sem erro`);
  }
});

console.log("");
console.log(`faixas de teste: ${NOITE} 22:30–23:30 e ${MANHA} 04:00–07:00 (dia da semana ${diaDaSemana(NOITE)} e ${diaDaSemana(MANHA)})`);
if (!falhas.length) console.log("Marcar pelo card do pipeline mostra a agenda do closer, e só ela.");
else console.log(`${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
