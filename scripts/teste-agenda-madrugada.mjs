// Horário de madrugada, de ponta a ponta, no CRM publicado.
//
// O closer não conseguia abrir horário depois das 18h e o SDR não via nada à
// noite. Eram quatro tetos diferentes, e nenhum dava erro na tela:
//
//   - o seletor "até" do cartão só oferecia hora MAIOR que o começo, então
//     "22:00 às 03:00" simplesmente não existia como opção;
//   - o servidor recusava fim menor que o início ("O fim tem de vir depois do
//     início"), e `unir` descartava a faixa invertida em silêncio;
//   - as pílulas do SDR eram contadas da meia-noite de hora em hora, e não do
//     início da faixa — faixa até 03:00 perdia o começo das 02:00 quando a
//     ponta era quebrada;
//   - a grade abria nas 07h e a agenda que só tinha madrugada parecia vazia.
//
// Este teste faz o caminho humano nos dois aparelhos: o closer libera
// 20:00–03:00, o SDR acha 01:00 na data certa e marca. Tudo dentro das contas
// de auditoria, que nascem e morrem no `try/finally` — inclusive as regras de
// agenda e a call.
//
//   node scripts/teste-agenda-madrugada.mjs
//   node scripts/teste-agenda-madrugada.mjs --base=https://nexo-crm.nexoborba.workers.dev
//   node scripts/teste-agenda-madrugada.mjs --so=390
import { chromium, devices, webkit } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
/* O telefone do lead de teste é SORTEADO por rodada. Fixo, ele batia no
   contato que a rodada anterior deixou e o cadastro voltava "já existe um
   contato com esse telefone" — o teste morria no meio por causa do próprio
   rastro. O rastro, agora, também é apagado no fim. */
const TEL_TESTE = `1195555${String(Math.floor(Math.random() * 9000) + 1000)}`;
const NOME_TESTE = `Madrugada de auditoria ${TEL_TESTE.slice(-4)}`;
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

/**
 * Apaga do documento o lead de teste, o contato dele e a call marcada.
 *
 * Direto no banco, e não por comando: `lead.apagar` é só do DONO e ainda exige
 * que o card esteja na lixeira, e o limpador das contas de auditoria não
 * reconhece este lead (ele não casa com nenhum padrão de lead de teste). Foi
 * assim que a primeira rodada deixou contato, card e call de madrugada em
 * produção.
 *
 * Os índices saem em ordem DECRESCENTE: tirar o de cima primeiro não desloca
 * os de baixo. E o documento é reescrito DENTRO do banco — ele tem meio
 * megabyte e não cabe em `--command`.
 */
function apagarLeadDeTeste(nomeDoContato) {
  const achados = d1(`SELECT
      (SELECT group_concat(c.key) FROM json_each(w.data,'$.contacts') c
        WHERE json_extract(c.value,'$.name') = ${cita(nomeDoContato)}) AS contatos,
      (SELECT group_concat(d.key) FROM json_each(w.data,'$.deals') d
        WHERE json_extract(d.value,'$.contactId') IN (
          SELECT json_extract(c2.value,'$.id') FROM json_each(w.data,'$.contacts') c2
           WHERE json_extract(c2.value,'$.name') = ${cita(nomeDoContato)})) AS deals,
      (SELECT group_concat(m.key) FROM json_each(w.data,'$.meetings') m
        WHERE json_extract(m.value,'$.dealId') IN (
          SELECT json_extract(d2.value,'$.id') FROM json_each(w.data,'$.deals') d2
           WHERE json_extract(d2.value,'$.contactId') IN (
             SELECT json_extract(c3.value,'$.id') FROM json_each(w.data,'$.contacts') c3
              WHERE json_extract(c3.value,'$.name') = ${cita(nomeDoContato)}))) AS calls,
      (SELECT group_concat(json_extract(m2.value,'$.id')) FROM json_each(w.data,'$.meetings') m2
        WHERE json_extract(m2.value,'$.dealId') IN (
          SELECT json_extract(d3.value,'$.id') FROM json_each(w.data,'$.deals') d3
           WHERE json_extract(d3.value,'$.contactId') IN (
             SELECT json_extract(c4.value,'$.id') FROM json_each(w.data,'$.contacts') c4
              WHERE json_extract(c4.value,'$.name') = ${cita(nomeDoContato)}))) AS ids_de_call
     FROM crm_workspaces w WHERE w.id = 'main'`)[0] || {};

  const chaves = (v) => String(v || "").split(",").filter((x) => x !== "")
    .map(Number).sort((a, b) => b - a);
  const recortes = [
    ...chaves(achados.calls).map((k) => `'$.meetings[${k}]'`),
    ...chaves(achados.deals).map((k) => `'$.deals[${k}]'`),
    ...chaves(achados.contatos).map((k) => `'$.contacts[${k}]'`),
  ];
  const total = recortes.length;
  if (total) {
    const expressao = recortes.reduce((dentro, caminho) => `json_remove(${dentro}, ${caminho})`, "data");
    d1(`UPDATE crm_workspaces SET data = ${expressao} WHERE id = 'main'`);
  }
  for (const id of String(achados.ids_de_call || "").split(",").filter(Boolean)) {
    d1(`DELETE FROM agenda_lembretes WHERE meeting_id = ${cita(id)}`);
  }
  // A conferência é uma SEGUNDA leitura, e não a contagem desta função.
  const sobrou = d1(`SELECT COUNT(*) AS n FROM json_each(
      (SELECT data FROM crm_workspaces WHERE id='main'), '$.contacts') c
     WHERE json_extract(c.value,'$.name') = ${cita(nomeDoContato)}`)[0];
  return { removidos: total, sobrou: Number(sobrou?.n ?? 0) };
}

/** A data de hoje em Brasília, e a soma de dias sobre ela. */
const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const diaDaSemana = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** A próxima data com este dia da semana, a partir de `minimo` dias à frente. */
function proximoDia(semana, minimo) {
  let d = somaDias(hojeBr(), minimo);
  for (let i = 0; i < 14; i += 1) { if (diaDaSemana(d) === semana) return d; d = somaDias(d, 1); }
  return d;
}

/**
 * A noite que o teste usa, e por que ela é DESTA semana.
 *
 * O card de escolha do closer responde "quanto ele tem livre" sobre a semana
 * que a tela buscou, que é a de hoje. Liberando a madrugada de uma terça da
 * semana que vem, o card diz "nada livre esta semana" — e diz a verdade: a
 * primeira versão deste teste acusava defeito onde não havia. A noite é a
 * próxima que ainda cabe na semana de hoje, e nunca um sábado, porque a
 * madrugada dele cai no domingo, que já é outra semana na grade.
 */
function proximaNoite(saltoDeSemanas) {
  let d = somaDias(hojeBr(), 1 + saltoDeSemanas);
  for (let i = 0; i < 7 && diaDaSemana(d) === 6; i += 1) d = somaDias(d, 1);
  return d;
}

const TELAS = [
  {
    nome: "1440", motor: chromium, toque: false,
    perfil: { viewport: { width: 1440, height: 900 } },
    /* Datas e dias da semana próprios por aparelho: os dois rodam na MESMA
       agenda de auditoria, e um teste não pode ler o horário que o outro
       deixou. */
    noite: proximaNoite(0), manha: somaDias(proximaNoite(0), 2), semanal: proximoDia(1, 2),
  },
  {
    nome: "390", motor: webkit, toque: true,
    perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } },
    noite: proximaNoite(1), manha: somaDias(proximaNoite(1), 2), semanal: proximoDia(3, 2),
  },
].filter((t) => !SO || t.nome === SO);

/**
 * Entra com uma das contas de auditoria e abre a Agenda.
 *
 * No celular o menu abre por TOQUE: `click()` do Playwright é mouse, e o
 * hambúrguer do WebKit ficou os 40 segundos do timeout esperando um evento que
 * o aparelho não produz. Quem abre o menu é a mesma função que o resto do
 * teste usa para tocar.
 */
async function abrirAgenda(p, vars, chave, toque) {
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await acionar(p, p.getByRole("button", { name: /^\s*entrar/i }).first(), toque);
    await p.waitForSelector(".app", { timeout: 60_000 });
  }
  await irParaAgenda(p, toque);
}

/** O item Agenda do menu, abrindo a gaveta primeiro se ela existir. */
async function irParaAgenda(p, toque) {
  const gaveta = p.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) {
    await acionar(p, gaveta.first(), toque);
    await dormir(600);
  }
  await acionar(p, p.getByRole("button", { name: "Agenda", exact: true }).first(), toque);
  await dormir(1400);
  // A gaveta cobre a grade no celular: fechar é parte de navegar.
  const fundo = p.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().tap().catch(() => null);
  await dormir(1200);
}

/** Leva o foco da grade até uma data, pelas setas — como a pessoa faz. */
async function irAoDia(p, data, toque) {
  await p.getByLabel("Visualização").selectOption("dia");
  await dormir(900);
  await acionar(p, p.getByRole("button", { name: "Hoje" }).first(), toque);
  await dormir(700);
  let atual = hojeBr();
  for (let i = 0; i < 40 && atual !== data; i += 1) {
    await acionar(p, p.getByRole("button", { name: "Próximo" }).first(), toque);
    await dormir(300);
    atual = somaDias(atual, 1);
  }
  await dormir(1400);
}

/** Toca (ou clica) no centro de um elemento, do jeito do aparelho. */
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
  /* No aparelho quem toca é o `tap()` do próprio localizador: ele espera o
     elemento ficar acionável e rola até ele. `touchscreen.tap(x,y)` sobre uma
     coordenada medida antes do tempo bate em quem ainda não terminou de
     entrar — foi assim que o hambúrguer do menu no WebKit gastou os 40
     segundos do timeout sem abrir a gaveta. */
  if (toque) { await loc.tap(); await dormir(200); return; }
  await loc.scrollIntoViewIfNeeded();
  await dormir(200);
  await loc.click();
}

/**
 * O closer libera uma faixa que atravessa a meia-noite.
 *
 * `fimEmMinutos` é contado do começo do dia: 03:00 do dia seguinte é 1620, que
 * é exatamente o valor que o seletor passou a oferecer.
 */
async function liberarFaixa(p, tela, { data, hora, fimEmMinutos, repeticao, viraODia = true }) {
  await irAoDia(p, data, tela.toque);
  const bloco = p.locator(`.cal-bloco.editavel[data-dia="${data}"][data-hora="${hora}"]`);
  if (!(await bloco.count())) throw new Error(`não achei o quadrinho de ${hora} em ${data}`);
  await acionar(p, bloco.first(), tela.toque);
  await dormir(900);
  const cartao = p.locator(".cal-cartao");
  if (!(await cartao.count())) throw new Error(`o clique em ${hora} não abriu o cartão`);

  const selects = cartao.locator(".cal-pilulas select");
  const opcoes = await selects.nth(1).locator("option").evaluateAll((os) => os.map((o) => o.value));
  if (!opcoes.includes(String(fimEmMinutos))) {
    throw new Error(`o seletor "até" não oferece ${fimEmMinutos} min (vai até ${opcoes[opcoes.length - 1]})`);
  }
  await selects.nth(1).selectOption(String(fimEmMinutos));
  await dormir(400);
  const nota = (await cartao.innerText()).replace(/\s+/g, " ");
  const avisou = /Atravessa a meia-noite/i.test(nota);
  if (viraODia && !avisou) throw new Error(`o cartão não avisou que atravessa a meia-noite: "${nota.slice(0, 120)}"`);
  if (!viraODia && avisou) throw new Error(`o cartão disse que atravessa a meia-noite, e esta faixa não atravessa`);
  await cartao.getByLabel("Repetição").selectOption(repeticao);
  await dormir(300);
  await acionar(p, cartao.getByRole("button", { name: /Salvar/ }).first(), tela.toque);
  await dormir(2600);
  return nota;
}

await comContasDeAuditoria(async (vars) => {
  /* Os ids das contas de auditoria, para conferir no banco o que a tela
     gravou. Nome, e não e-mail: `members[].id` é o que a agenda cita. */
  const equipe = d1("SELECT id, email, name FROM users WHERE email LIKE 'auditoria+%'");
  const closer = equipe.find((x) => x.email === "auditoria+closer@nexo.local");
  const sdr = equipe.find((x) => x.email === "auditoria+sdr@nexo.local");
  if (!closer || !sdr) { falha("contas de auditoria", "não achei o closer e o SDR de auditoria"); }

  for (const tela of TELAS) {
    console.log(`\n--- ${tela.nome} ---`);
    const browser = await tela.motor.launch();
    const erros = [];
    try {
      // ---------------------------------------------------- o closer libera
      const ctxCloser = await browser.newContext({
        ...tela.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      });
      await calarFaixas(ctxCloser);
      const pc = await ctxCloser.newPage();
      pc.setDefaultTimeout(40_000);
      pc.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));
      await abrirAgenda(pc, vars, "AUDIT_CLOSER", tela.toque);

      // (1) só este dia: 20:00 às 03:00 numa terça
      const madrugada = somaDias(tela.noite, 1);
      try {
        await liberarFaixa(pc, tela, { data: tela.noite, hora: "20:00", fimEmMinutos: 20 * 60 + 420, repeticao: "nao" });
        const ex = d1(`SELECT data, tipo, inicio, fim FROM agenda_excecoes
                        WHERE member_id = ${cita(closer.id)} AND data IN (${cita(tela.noite)}, ${cita(madrugada)})
                        ORDER BY data, inicio`);
        const vistos = ex.map((e) => `${e.data} ${e.tipo} ${e.inicio}-${e.fim}`);
        const esperado = [`${tela.noite} livre 20:00-24:00`, `${madrugada} livre 00:00-03:00`];
        if (JSON.stringify(vistos) === JSON.stringify(esperado)) {
          ok(`${tela.nome} só este dia: ${tela.noite} 20:00–24:00 + ${madrugada} 00:00–03:00`);
        } else {
          falha(`${tela.nome} só este dia: o banco diz ${JSON.stringify(vistos)}, esperava ${JSON.stringify(esperado)}`);
        }
      } catch (e) { falha(`${tela.nome} só este dia: ${e.message}`); }

      // (2) a grade desenha as duas pontas, cada uma na sua coluna
      try {
        await pc.getByLabel("Visualização").selectOption("semana");
        await dormir(2200);
        const temNoite = await pc.locator(`.cal-bloco.disponivel[data-dia="${tela.noite}"][data-hora="23:00"]`).count();
        const alvorada = await pc.locator(`.cal-bloco.disponivel[data-dia="${madrugada}"][data-hora="02:00"]`).count();
        if (temNoite && alvorada) ok(`${tela.nome} a grade mostra 23:00 na noite e 02:00 na madrugada`);
        else falha(`${tela.nome} grade: 23:00 da noite ${temNoite ? "ok" : "FALTA"}, 02:00 da madrugada ${alvorada ? "ok" : "FALTA"}`);
      } catch (e) { falha(`${tela.nome} grade: ${e.message}`); }

      /* (3) DE MANHÃ CEDO, sem atravessar nada: 04:00 às 07:00.
         É o outro lado do mesmo teto. A madrugada provava que o fim podia
         virar o dia; este caso prova que o COMEÇO pode ser antes das 07h, que
         é onde a grade abre — e que o cartão não inventa aviso de meia-noite
         onde ela não é atravessada. */
      try {
        await liberarFaixa(pc, tela, {
          data: tela.manha, hora: "04:00", fimEmMinutos: 7 * 60, repeticao: "nao", viraODia: false,
        });
        const ex = d1(`SELECT data, tipo, inicio, fim FROM agenda_excecoes
                        WHERE member_id = ${cita(closer.id)} AND data = ${cita(tela.manha)}
                        ORDER BY inicio`);
        const vistos = ex.map((e) => `${e.data} ${e.tipo} ${e.inicio}-${e.fim}`);
        const esperado = [`${tela.manha} livre 04:00-07:00`];
        if (JSON.stringify(vistos) === JSON.stringify(esperado)) ok(`${tela.nome} manhã cedo: ${tela.manha} 04:00–07:00`);
        else falha(`${tela.nome} manhã cedo: o banco diz ${JSON.stringify(vistos)}, esperava ${JSON.stringify(esperado)}`);
      } catch (e) { falha(`${tela.nome} manhã cedo: ${e.message}`); }

      /* (4) toda semana, atravessando com a madrugada INTEIRA: 22:00 às 07:00.
         Nove horas seguidas viradas em duas regras — a prova de que o pedaço
         da madrugada não é um caso pequeno de três horas. */
      try {
        await liberarFaixa(pc, tela, { data: tela.semanal, hora: "22:00", fimEmMinutos: 22 * 60 + 540, repeticao: "semana" });
        const semana = diaDaSemana(tela.semanal), seguinte = (semana + 1) % 7;
        const regras = d1(`SELECT dia, inicio, fim FROM agenda_regras
                            WHERE member_id = ${cita(closer.id)} AND dia IN (${semana}, ${seguinte})
                            ORDER BY dia, inicio`);
        const temNoite = regras.some((r) => Number(r.dia) === semana && r.inicio === "22:00" && r.fim === "24:00");
        const temAlvorada = regras.some((r) => Number(r.dia) === seguinte && r.inicio === "00:00" && r.fim === "07:00");
        if (temNoite && temAlvorada) ok(`${tela.nome} toda semana: dia ${semana} 22:00–24:00 + dia ${seguinte} 00:00–07:00`);
        else falha(`${tela.nome} toda semana: o banco diz ${JSON.stringify(regras)}`);
      } catch (e) { falha(`${tela.nome} toda semana: o banco diz — ${e.message}`); }

      await ctxCloser.close();

      // ------------------------------------------------------- o SDR marca
      const ctxSdr = await browser.newContext({
        ...tela.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      });
      await calarFaixas(ctxSdr);
      const ps = await ctxSdr.newPage();
      ps.setDefaultTimeout(40_000);
      ps.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));
      await abrirAgenda(ps, vars, "AUDIT_SDR", tela.toque);

      /* O lead entra pela API, com o cookie desta mesma sessão: o que está
         sendo medido é a agenda, e o cadastro de lead já tem teste próprio.
         O RESPONSÁVEL é a própria conta de auditoria — nunca o padrão da
         tela, que é uma pessoa de verdade. */
      const lead = await ps.evaluate(async ({ nome, tel }) => {
        const ler = await fetch("/api/crm", { credentials: "same-origin" });
        const { revision, actor } = await ler.json();
        const r = await fetch("/api/crm", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "lead.save", revision,
            payload: { name: nome, phone: tel, ownerId: actor.id, source: "Instagram" },
          }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
        const contato = (j.state.contacts || []).find((c) => c.name === nome);
        const novo = (j.state.deals || []).find((d) => d.contactId === contato?.id);
        return { id: novo?.id || "", actorId: actor.id };
      }, { nome: NOME_TESTE, tel: TEL_TESTE });
      if (!lead.id) falha(`${tela.nome} SDR: não consegui cadastrar o lead de auditoria`);

      await ps.reload({ waitUntil: "domcontentloaded" });
      await ps.waitForSelector(".app", { timeout: 60_000 });
      await dormir(1200);
      await irParaAgenda(ps, tela.toque);

      // A primeira tela do SDR é a escolha do closer.
      try {
        const card = ps.locator(".cal-escolha-card", { hasText: "Auditoria Closer" }).first();
        if (await card.count()) {
          /* O card diz quanto o closer tem livre. Com a agenda só de
             madrugada, "nada livre esta semana" aqui seria o defeito antigo
             aparecendo na primeira tela. */
          const resumo = (await card.innerText()).replace(/\s+/g, " ");
          if (/nada livre/i.test(resumo)) falha(`${tela.nome} escolha do closer: "${resumo}"`);
          else ok(`${tela.nome} escolha do closer: ${resumo.slice(0, 90)}`);
          await acionar(ps, card, tela.toque);
          await dormir(2200);
        }
      } catch (e) { falha(`${tela.nome} escolha do closer: ${e.message}`); }

      // (4) a pílula de 01:00 na data da madrugada
      let callOk = false;
      try {
        await irAoDia(ps, madrugada, tela.toque);
        /* ONDE A GRADE ABRIU. Com madrugada como único horário, ela tem de
           abrir mostrando a madrugada — senão o SDR vê coluna vazia. */
        const rolagem = await ps.locator(".cal-grade").evaluate((el) => el.scrollTop);
        if (rolagem > 6 * 34) falha(`${tela.nome} a grade abriu rolada em ${rolagem}px, longe da madrugada`);
        else ok(`${tela.nome} a grade abriu na madrugada (scrollTop ${rolagem}px)`);

        const pilulas = await ps.locator(".cal-slot").evaluateAll((bs) => bs.map((b) => b.dataset.hora));
        const esperadas = ["00:00", "01:00", "02:00"];
        if (esperadas.every((h) => pilulas.includes(h))) ok(`${tela.nome} pílulas da madrugada: ${pilulas.join(", ")}`);
        else falha(`${tela.nome} pílulas: achei ${JSON.stringify(pilulas)}, faltou de ${JSON.stringify(esperadas)}`);

        const uma = ps.locator('.cal-slot[data-hora="01:00"]').first();
        if (!(await uma.count())) throw new Error("não há pílula de 01:00");
        await acionar(ps, uma, tela.toque);
        await dormir(1000);
        const confirmar = ps.locator(".cal-confirmar");
        if (!(await confirmar.count())) throw new Error("a pílula de 01:00 não abriu a confirmação");
        await acionar(ps, confirmar.locator(`button[data-lead="${lead.id}"]`).first(), tela.toque);
        await dormir(500);
        await acionar(ps, confirmar.getByRole("button", { name: /Agendar call/ }).first(), tela.toque);
        await dormir(3000);

        /* A PROVA é o instante gravado, lido do documento: 01:00 de Brasília
           na data da madrugada é 04:00Z do mesmo dia. */
        const marcada = await ps.evaluate(async (dealId) => {
          const r = await fetch("/api/crm", { credentials: "same-origin" });
          const j = await r.json();
          const m = (j.state.meetings || []).find((x) => x.dealId === dealId);
          return m ? { start: m.start, duration: m.duration } : null;
        }, lead.id);
        if (!marcada) throw new Error("a call não foi gravada");
        const emBrasilia = new Date(Date.parse(marcada.start) - 3 * 3_600_000).toISOString();
        const dataBr = emBrasilia.slice(0, 10), horaBr = emBrasilia.slice(11, 16);
        if (dataBr === madrugada && horaBr === "01:00") {
          ok(`${tela.nome} call marcada em ${dataBr} 01:00 de Brasília (${marcada.start}, ${marcada.duration} min)`);
          callOk = true;
        } else {
          falha(`${tela.nome} a call caiu em ${dataBr} ${horaBr} de Brasília, e não em ${madrugada} 01:00`);
        }
      } catch (e) { falha(`${tela.nome} SDR na madrugada: ${e.message}`); }

      /* (6) A PÍLULA DAS 06:00. Último começo que cabe numa faixa até 07:00 —
         e, antes, a grade abria nas 07h e esta faixa inteira ficava acima da
         borda, invisível. */
      try {
        await irAoDia(ps, tela.manha, tela.toque);
        const rolagem = await ps.locator(".cal-grade").evaluate((el) => el.scrollTop);
        const pilulas = await ps.locator(".cal-slot").evaluateAll((bs) => bs.map((b) => b.dataset.hora));
        const esperadas = ["04:00", "05:00", "06:00"];
        if (esperadas.every((h) => pilulas.includes(h))) {
          ok(`${tela.nome} manhã cedo, pílulas: ${pilulas.join(", ")} (grade aberta em ${rolagem}px)`);
        } else {
          falha(`${tela.nome} manhã cedo, pílulas: achei ${JSON.stringify(pilulas)}, faltou de ${JSON.stringify(esperadas)} (grade em ${rolagem}px)`);
        }
        const seis = ps.locator('.cal-slot[data-hora="06:00"]');
        if (!(await seis.count())) falha(`${tela.nome} a pílula das 06:00 não existe`);
        else if (!(await seis.first().isVisible())) falha(`${tela.nome} a pílula das 06:00 existe mas não está na tela`);
        else ok(`${tela.nome} a pílula das 06:00 está visível sem rolar`);
      } catch (e) { falha(`${tela.nome} manhã cedo no SDR: ${e.message}`); }

      if (!callOk) await ps.screenshot({ path: `auditoria-celular/madrugada-${tela.nome}.png` }).catch(() => {});
      /* O LEAD DE TESTE SAI DAQUI, e não do limpador das contas de auditoria:
         ele não casa com nenhum padrão de lead de teste, e a primeira rodada
         deixou contato, card e call em produção. `lead.apagar` leva a call
         com ele. */
      await ctxSdr.close();
      try {
        const limpeza = apagarLeadDeTeste(NOME_TESTE);
        if (limpeza.sobrou) falha(`${tela.nome} limpeza: ainda há contato "${NOME_TESTE}" no documento`);
        else ok(`${tela.nome} limpeza: ${limpeza.removidos} registro(s) de teste fora do documento`);
      } catch (e) { falha(`${tela.nome} limpeza: ${String(e.message).slice(0, 140)}`); }
    } catch (e) {
      falha(`${tela.nome}: ERRO ${String(e.message).slice(0, 180)}`);
    }
    await browser.close();
    const reais = erros.filter((m) => !/ResizeObserver|Script error/i.test(m));
    if (reais.length) falha(`${tela.nome} console: ${reais.slice(0, 3).join(" | ")}`);
    else ok(`${tela.nome} console sem erro`);
  }
});

console.log("");
if (!falhas.length) console.log("Madrugada liberada e marcada nos dois aparelhos.");
else console.log(`${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
