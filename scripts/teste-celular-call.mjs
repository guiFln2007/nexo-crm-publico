// Marcar uma call pelo iPhone, letra por letra e toque por toque.
//
// Em 30/11 o SDR SDR Dois gravou o celular tentando fazer isto e não
// conseguiu em nenhum dos dois caminhos:
//
// 1. No modal "Uma nova oportunidade", a cada letra digitada no Nome o teclado
//    fechava e reabria, e num momento o campo zerou. O `Modal` tinha
//    `onFechar` — arrow function nova a cada render — como DEPENDÊNCIA do
//    efeito que manda o foco para dentro dele: o efeito rodava a cada tecla e
//    jogava o foco no X do cabeçalho, que é o primeiro `button` em ordem de
//    documento.
// 2. No cartão "Confirmar call", tocar no lead da lista só piscava a linha e
//    "Agendar call" seguia dizendo "Escolha o lead da call.". A escolha
//    esperava o `click`, e o `click` não vinha: o dedo encostava com o teclado
//    aberto, o campo perdia o foco, a folha mudava de lugar e o WebKit
//    desistia do clique.
//
// Este teste cobra os dois no caminho de verdade — WebKit, `isMobile`,
// `hasTouch`, `keyboard.type` com atraso e `tap()` —, mede a barra da Agenda e
// grava vídeo. Tudo acontece DENTRO das contas de auditoria, inclusive o
// closer da call: ver `feedback-teste-no-ar-conta-auditoria`.
//
//   node scripts/teste-celular-call.mjs
//   node scripts/teste-celular-call.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { devices, webkit } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
/* HTTPS mesmo na própria máquina: o cookie de sessão é `Secure` e o WebKit
   descarta cookie `Secure` vindo de http, até em 127.0.0.1. */
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local") || BASE.includes("127.0.0.1");
const PASTA = join("auditoria-celular", "celular-call");
mkdirSync(PASTA, { recursive: true });

const SELO = new Date().toISOString().slice(11, 16).replace(":", "");
const NOME_LEAD = `Lead da auditoria Celular ${SELO}`;
const NOME_LEAD2 = `Lead da auditoria Cartao ${SELO}`;
const NOME_CLOSER = "Auditoria Closer";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rotuloDia = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

const relatorio = [];
let passoAtual = "";
async function passo(nome, pagina, fn) {
  passoAtual = nome;
  const inicio = Date.now();
  try {
    const detalhe = await fn();
    relatorio.push({ nome, estado: "ok", detalhe: detalhe ?? "", ms: Date.now() - inicio });
    console.log(`  ok    ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  } catch (e) {
    const msg = String(e?.message || e).split("\n")[0].slice(0, 220);
    relatorio.push({ nome, estado: "FALHA", detalhe: msg, ms: Date.now() - inicio });
    console.log(`  FALHA ${nome} — ${msg}`);
    if (pagina) await pagina.screenshot({ path: join(PASTA, `falha-${nome.replace(/[^a-z0-9]+/gi, "-")}.png`), fullPage: false }).catch(() => null);
  }
}
const exigir = (cond, msg) => {if (!cond) throw new Error(msg);};

async function esperar(cond, descricao, limite = 20_000) {
  const fim = Date.now() + limite;
  for (;;) {
    if (await cond().catch(() => false)) return true;
    if (Date.now() > fim) throw new Error(descricao);
    await dormir(250);
  }
}

// --- login -----------------------------------------------------------------
async function abrir(browser, vars, chave) {
  const ctx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true,
    ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    recordVideo: { dir: PASTA, size: { width: 390, height: 844 } },
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(25_000);
  const erros = [];
  p.on("console", (m) => {if (m.type() === "error") erros.push(m.text().slice(0, 200));});
  p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)));
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 45_000 });
  }
  await dormir(1200);
  return { ctx, p, erros };
}

/** Vai para uma tela do menu, pelo botão da gaveta — como a equipe navega. */
async function tela(p, rotulo) {
  const gaveta = p.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().tap(); await dormir(500); }
  await p.getByRole("button", { name: rotulo, exact: true }).first().tap();
  await dormir(1100);
  const fundo = p.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().tap().catch(() => null);
  await dormir(500);
}

// --- a agenda --------------------------------------------------------------
const blocoEditavel = (p, dia, hora) =>
  p.getByRole("button", { name: new RegExp(`^(Abrir|Fechar) ${hora} de ${rotuloDia(dia)}$`) });
const blocoLivre = (p, dia, hora) =>
  p.getByRole("button", { name: `Marcar call ${rotuloDia(dia)} ${hora}` });

/** Anda com a seta até o dia pedido aparecer (no celular a Agenda abre no Dia). */
async function irAoDia(p, achar, quantos = 10) {
  for (let i = 0; i < quantos; i += 1) {
    if (await achar.count()) return true;
    const proximo = p.getByRole("button", { name: "Próximo" });
    if (!(await proximo.count())) return false;
    await proximo.tap();
    await dormir(1000);
  }
  return (await achar.count()) > 0;
}

/**
 * O closer abre uma FAIXA na grade.
 *
 * Meia hora não serve: a call dura 60 minutos (`DURACAO_CALL`), e o SDR só vê
 * pílula de horário onde uma call INTEIRA cabe. Com um bloco solto aberto, a
 * grade do SDR fica vazia e o teste reclama de um horário que o closer
 * liberou de verdade. O cartão tem "Começa às" e "Termina às": a faixa sai
 * num toque só.
 */
async function liberarFaixa(p, dia, de, ate) {
  await tela(p, "Agenda");
  await p.waitForSelector(".cal-grade", { timeout: 30_000 });
  await dormir(1500);
  const bloco = blocoEditavel(p, dia, de);
  exigir(await irAoDia(p, bloco), `a grade não chegou em ${rotuloDia(dia)}`);
  await bloco.first().scrollIntoViewIfNeeded();
  await bloco.first().tap();
  await dormir(900);
  await p.waitForSelector(".cal-cartao", { timeout: 15_000 });
  const selects = p.locator(".cal-cartao .cal-pilula.editavel select");
  await selects.nth(0).selectOption({ label: de });
  await selects.nth(1).selectOption({ label: ate });
  const rep = p.locator('.cal-cartao select[aria-label="Repetição"]');
  if (await rep.count()) await rep.selectOption("nao").catch(() => null);
  await p.locator(".cal-cartao").getByRole("button", { name: /^Salvar$/ }).tap();
  await esperar(async () => (await p.locator(".cal-cartao").count()) === 0, "o cartão do horário não fechou");
  await dormir(1800);
  return `${rotuloDia(dia)} ${de}–${ate}`;
}

async function escolherCloser(p, nome) {
  await p.waitForSelector(".cal-escolha-card, .cal-grade", { timeout: 30_000 });
  const cartao = p.locator(".cal-escolha-card").filter({ hasText: nome }).first();
  if (await cartao.count()) { await cartao.tap(); await dormir(1500); }
  else {
    const deQuem = await p.locator(".cal-de-quem").innerText().catch(() => "");
    const trocar = p.getByRole("button", { name: /Trocar closer/ });
    if (!deQuem.includes(nome) && (await trocar.count())) {
      await trocar.tap();
      await dormir(1100);
      await p.locator(".cal-escolha-card").filter({ hasText: nome }).first().tap();
      await dormir(1500);
    }
  }
  await p.waitForSelector(".cal-grade", { timeout: 25_000 });
}

// ---------------------------------------------------------------------------
await comContasDeAuditoria(async (vars) => {
  const browser = await webkit.launch();

  // === 1. o closer de auditoria abre dois horários ==========================
  const dia = somaDias(hojeBr(), 3);
  /* Duas calls de 60 min cabem em 14:00–16:00, e a segunda pílula que o SDR
     vê é a de 15:00 — a de 14:30 também existe, mas some quando a primeira
     call é marcada. */
  const HORAS = ["14:00", "15:00"];
  console.log(`\n-- closer de auditoria liberando 14:00–16:00 de ${rotuloDia(dia)}`);
  const closer = await abrir(browser, vars, "AUDIT_CLOSER");
  await passo("closer libera a faixa", closer.p, () => liberarFaixa(closer.p, dia, "14:00", "16:00"));
  await closer.ctx.close();

  // === 2. o SDR de auditoria, no iPhone =====================================
  console.log("\n-- SDR de auditoria no iPhone 13 (WebKit, isMobile, hasTouch)");
  const { ctx, p, erros } = await abrir(browser, vars, "AUDIT_SDR");

  // --- 2a. o modal de lead: letra por letra -------------------------------
  await passo("modal de lead: o foco não sai do campo a cada letra", p, async () => {
    /* O quadro com o "+" por coluna é o Pipeline. "Leads" é a LISTA, e lá o
       botão se chama outra coisa. */
    await tela(p, "Pipeline de vendas");
    await p.waitForSelector(".kanban, .empty", { timeout: 25_000 });
    await dormir(900);
    const abrirModal = p.getByRole("button", { name: /Adicionar lead em Em conversa/ }).first();
    exigir(await abrirModal.count(), 'o botão "Adicionar lead em Em conversa" não está na tela');
    await abrirModal.tap();
    await p.waitForSelector(".m-caixa", { timeout: 20_000 });
    await dormir(700);

    const campo = p.locator('.m-caixa input[name="name"]');
    await campo.tap();
    await dormir(400);

    /* O conserto é aqui: digitar letra por letra e perguntar, DEPOIS DE CADA
       UMA, quem está com o foco e o que o campo tem dentro. Com o bug, o foco
       ia para o X do cabeçalho na primeira tecla e o valor parava em uma letra
       (ou voltava para o placeholder). O teclado do iPhone não existe no
       emulador, mas o roubo de foco que o fechava, sim. */
    const perdas = [];
    for (let i = 0; i < NOME_LEAD.length; i += 1) {
      await p.keyboard.type(NOME_LEAD[i], { delay: 45 });
      await dormir(35);
      const estado = await p.evaluate(() => {
        const a = document.activeElement;
        const el = document.querySelector('.m-caixa input[name="name"]');
        return {
          focoNoCampo: a === el,
          foco: a ? `${a.tagName.toLowerCase()}${a.className ? "." + String(a.className).split(" ")[0] : ""}` : "nenhum",
          valor: el ? el.value : null,
        };
      });
      const esperado = NOME_LEAD.slice(0, i + 1);
      if (!estado.focoNoCampo) perdas.push(`letra ${i + 1} ("${NOME_LEAD[i]}"): foco em ${estado.foco}`);
      else if (estado.valor !== esperado) perdas.push(`letra ${i + 1}: campo tem "${estado.valor}", esperado "${esperado}"`);
      if (perdas.length >= 3) break;
    }
    await p.screenshot({ path: join(PASTA, "1-modal-lead-digitado.png") });
    exigir(!perdas.length, perdas.join(" | "));
    return `${NOME_LEAD.length} letras, foco e valor intactos em todas`;
  });

  await passo("modal de lead: salva e o card aparece", p, async () => {
    await p.locator('.m-caixa input[name="phone"]').tap();
    await p.keyboard.type("11" + String(Math.floor(Math.random() * 900000000) + 100000000), { delay: 20 });
    const canal = p.locator('.m-caixa select[name="source"]');
    if (await canal.count()) await canal.selectOption("WhatsApp").catch(() => null);
    await p.locator(".m-caixa").getByRole("button", { name: /^Salvar$/ }).tap();
    await esperar(async () => (await p.locator(".m-caixa").count()) === 0, "o modal do lead não fechou");
    await dormir(1500);
    await esperar(async () => (await p.locator("article.lead-card").filter({ hasText: NOME_LEAD }).count()) > 0,
      "o lead salvo não apareceu no pipeline");
    return NOME_LEAD;
  });

  // --- 2b. a barra da Agenda ----------------------------------------------
  await passo("barra da Agenda: duas linhas, um menu, data inteira", p, async () => {
    await tela(p, "Agenda");
    await escolherCloser(p, NOME_CLOSER);
    await dormir(1200);
    await p.screenshot({ path: join(PASTA, "2-barra-agenda.png") });
    const medida = await p.evaluate(() => {
      const r = (s) => {const el = document.querySelector(s); return el ? el.getBoundingClientRect() : null;};
      const deQuem = r(".cal-de-quem");
      const datas = r(".cal-nav-datas");
      const trocar = r(".cal-trocar");
      const hoje = r(".cal-hoje");
      const data = document.querySelector(".cal-data");
      const menus = [...document.querySelectorAll(".app svg.lucide-menu")]
        .filter((s) => {const b = s.getBoundingClientRect(); return b.width > 0 && b.height > 0;}).length;
      const topo = r(".cal-topo");
      return {
        deQuem, datas, trocar, hoje, menus,
        dataTexto: data ? data.textContent : null,
        dataCortada: data ? data.scrollWidth > data.clientWidth + 1 : null,
        topoLargura: topo ? topo.width : 0,
        janela: window.innerWidth,
      };
    });
    exigir(medida.deQuem && medida.datas, "a barra não tem as duas caixas (.cal-de-quem e .cal-nav-datas)");
    exigir(medida.datas.top >= medida.deQuem.bottom - 1,
      `as duas caixas estão na mesma linha: closer termina em ${Math.round(medida.deQuem.bottom)} e as datas começam em ${Math.round(medida.datas.top)}`);
    exigir(medida.trocar && medida.hoje, 'faltam os botões "Trocar" e "Hoje"');
    const cruzam = medida.trocar.right > medida.hoje.left && medida.trocar.left < medida.hoje.right
      && medida.trocar.bottom > medida.hoje.top && medida.trocar.top < medida.hoje.bottom;
    exigir(!cruzam, '"Trocar" e "Hoje" estão desenhados um por cima do outro');
    exigir(medida.menus === 1, `${medida.menus} ícones de menu na tela (tem de ser 1)`);
    exigir(medida.dataCortada === false, `a data "${medida.dataTexto}" está cortada`);
    return `data "${medida.dataTexto}" inteira, ${medida.menus} menu, duas linhas`;
  });

  // --- 2c. o cartão Confirmar call: folha de baixo e toque ----------------
  await passo("Confirmar call: folha de baixo, não popover no meio da tela", p, async () => {
    const pilula = blocoLivre(p, dia, HORAS[0]);
    exigir(await irAoDia(p, pilula), `o horário livre de ${rotuloDia(dia)} não apareceu para o SDR`);
    await pilula.first().scrollIntoViewIfNeeded();
    await pilula.first().tap();
    await dormir(1000);
    await p.waitForSelector(".cal-confirmar", { timeout: 15_000 });
    await p.screenshot({ path: join(PASTA, "3-confirmar-folha.png") });
    const m = await p.evaluate(() => {
      const el = document.querySelector(".cal-confirmar");
      const b = el.getBoundingClientRect();
      const pe = el.querySelector(".cal-confirmar-pe").getBoundingClientRect();
      return { folha: el.dataset.folha === "1", top: b.top, bottom: b.bottom, left: b.left, right: b.right,
        peBottom: pe.bottom, altura: window.innerHeight, largura: window.innerWidth };
    });
    exigir(m.folha, "o cartão não entrou em modo folha de baixo (data-folha)");
    exigir(m.altura - m.bottom < 40, `a folha não está encostada no fundo: sobra ${Math.round(m.altura - m.bottom)}px`);
    exigir(m.peBottom <= m.altura + 1, "os botões do pé estão fora da tela");
    exigir(m.left >= 0 && m.right <= m.largura + 1, "a folha vaza para os lados");
    return `folha ${Math.round(m.left)}–${Math.round(m.right)}px, fundo a ${Math.round(m.altura - m.bottom)}px`;
  });

  await passo("Confirmar call: o toque na lista escolhe o lead", p, async () => {
    const linha = p.locator(".cal-lead-lista button[data-lead]").filter({ hasText: NOME_LEAD }).first();
    exigir(await linha.count(), `"${NOME_LEAD}" não está na lista de leads do SDR`);
    await linha.tap();
    await dormir(700);
    /* A prova é a ficha com X, que só existe depois de a escolha ter pegado.
       Com o bug, a linha piscava e a lista continuava ali. */
    await esperar(async () => (await p.locator(".cal-lead-escolhido[data-escolhido]").count()) > 0,
      "o lead não ficou escolhido depois do toque (a linha só piscou)");
    const ficha = await p.locator(".cal-lead-escolhido").innerText();
    exigir(ficha.includes(NOME_LEAD.slice(0, 20)), `a ficha mostra "${ficha}" em vez do lead escolhido`);
    exigir(await p.locator(".cal-lead-tirar").count(), "a ficha do lead escolhido não tem o X para tirar");
    await p.screenshot({ path: join(PASTA, "4-lead-escolhido.png") });
    return ficha.replace(/\s+/g, " ").slice(0, 60);
  });

  await passo("Confirmar call: o X tira o lead e a lista volta", p, async () => {
    await p.locator(".cal-lead-tirar").tap();
    await dormir(600);
    await esperar(async () => (await p.locator(".cal-busca input").count()) > 0,
      "o X não devolveu a busca de leads");
    const linha = p.locator(".cal-lead-lista button[data-lead]").filter({ hasText: NOME_LEAD }).first();
    await linha.tap();
    await dormir(600);
    await esperar(async () => (await p.locator(".cal-lead-escolhido[data-escolhido]").count()) > 0,
      "o segundo toque não escolheu o lead");
    return "tira e escolhe de novo";
  });

  await passo("Confirmar call: Agendar call grava", p, async () => {
    await p.locator(".cal-confirmar").getByRole("button", { name: /Agendar call/ }).tap();
    await esperar(async () => (await p.locator(".cal-confirmar").count()) === 0,
      "o cartão não fechou depois de Agendar call", 30_000);
    await dormir(2500);
    const bloco = p.locator(".cal-call").filter({ hasText: NOME_LEAD.slice(0, 16) });
    await esperar(async () => (await bloco.count()) > 0, "a call marcada não apareceu na grade", 25_000);
    await p.screenshot({ path: join(PASTA, "5-call-na-grade.png") });
    return `call de ${HORAS[0]} na grade`;
  });

  // --- 2d. "+ Novo lead" de dentro do cartão ------------------------------
  await passo('Confirmar call: "+ Novo lead" abre o cadastro e volta com o lead', p, async () => {
    const pilula = blocoLivre(p, dia, HORAS[1]);
    exigir(await irAoDia(p, pilula), `o segundo horário (${HORAS[1]}) não apareceu`);
    await pilula.first().scrollIntoViewIfNeeded();
    await pilula.first().tap();
    await dormir(1000);
    await p.waitForSelector(".cal-confirmar", { timeout: 15_000 });
    await p.locator(".cal-lead-novo").tap();
    await esperar(async () => (await p.locator(".m-caixa").count()) > 0,
      '"+ Novo lead" não abriu o cadastro (só piscou)');
    await dormir(800);
    const campo = p.locator('.m-caixa input[name="name"]');
    await campo.tap();
    await p.keyboard.type(NOME_LEAD2, { delay: 25 });
    exigir(await campo.inputValue() === NOME_LEAD2, "o nome digitado no cadastro não ficou inteiro");
    await p.locator('.m-caixa input[name="phone"]').tap();
    await p.keyboard.type("11" + String(Math.floor(Math.random() * 900000000) + 100000000), { delay: 20 });
    const canal = p.locator('.m-caixa select[name="source"]');
    if (await canal.count()) await canal.selectOption("WhatsApp").catch(() => null);
    await p.locator(".m-caixa").getByRole("button", { name: /^Salvar$/ }).tap();
    await esperar(async () => (await p.locator(".m-caixa").count()) === 0, "o cadastro não fechou");
    await dormir(2000);
    /* O cartão volta com o lead novo já escolhido: é o combinado do
       `onNovoLead` da Agenda, e é o que evita o SDR achar o horário de novo. */
    await esperar(async () => (await p.locator(".cal-confirmar").count()) > 0,
      "o cartão Confirmar call não voltou depois do cadastro", 25_000);
    await esperar(async () => (await p.locator(".cal-lead-escolhido[data-escolhido]").count()) > 0,
      "o cartão voltou sem o lead novo escolhido");
    const ficha = await p.locator(".cal-lead-escolhido").innerText();
    exigir(ficha.includes(NOME_LEAD2.slice(0, 20)), `voltou com "${ficha}" em vez do lead recém-criado`);
    await p.screenshot({ path: join(PASTA, "6-novo-lead-escolhido.png") });
    await p.locator(".cal-confirmar").getByRole("button", { name: /Agendar call/ }).tap();
    await esperar(async () => (await p.locator(".cal-confirmar").count()) === 0,
      "a segunda call não foi gravada", 30_000);
    await dormir(2000);
    return NOME_LEAD2;
  });

  // --- 2e. o SDR vê os leads dele -----------------------------------------
  await passo("o SDR vê os leads dele", p, async () => {
    await tela(p, "Pipeline de vendas");
    await dormir(1800);
    const cards = await p.locator("article.lead-card").count();
    await p.screenshot({ path: join(PASTA, "7-pipeline-do-sdr.png") });
    exigir(cards >= 2, `o SDR só vê ${cards} card(s) no quadro depois de cadastrar dois`);
    await tela(p, "Leads");
    await dormir(2000);
    const texto = await p.locator(".app").innerText();
    await p.screenshot({ path: join(PASTA, "8-leads-do-sdr.png") });
    const faltando = [NOME_LEAD, NOME_LEAD2].filter((n) => !texto.includes(n));
    exigir(!faltando.length, `a lista Leads não mostra: ${faltando.join(", ")}`);
    return `${cards} cards no quadro, os dois leads na lista`;
  });

  await passo("console sem erro", null, async () => {
    const graves = erros.filter((e) => !/favicon|Failed to load resource|manifest/i.test(e));
    exigir(!graves.length, graves.slice(0, 3).join(" | "));
    return "limpo";
  });

  const video = p.video();
  await ctx.close();
  const caminho = video ? await video.path().catch(() => null) : null;
  if (caminho) console.log(`\nvídeo: ${caminho}`);
  await browser.close();
}, { local: LOCAL });

// --- fechamento ------------------------------------------------------------
const falhas = relatorio.filter((r) => r.estado !== "ok");
writeFileSync(join(PASTA, "relatorio.json"),
  JSON.stringify({ base: BASE, em: new Date().toISOString(), passos: relatorio }, null, 2), "utf8");
console.log(`\n${relatorio.length - falhas.length}/${relatorio.length} passos ok. Prints e vídeo em ${PASTA}/`);
if (falhas.length) {
  for (const f of falhas) console.log(`  FALHA ${f.nome} — ${f.detalhe}`);
  process.exitCode = 1;
}
if (passoAtual) { /* só para o linter não reclamar do rastro do passo atual */ }
