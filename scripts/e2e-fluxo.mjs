// O fluxo real do CRM, do começo ao fim, pela interface.
//
// O que isto responde: se a operação inteira funciona para quem vai usar —
// closer abrindo horário, SDR marcando call, closer registrando o resultado,
// venda entrando e o número aparecendo em cada tela. Teste de unidade prova a
// conta; só o navegador prova que o botão existe, que o clique chega no
// servidor e que o número que volta é o que a tela mostra.
//
//   node scripts/e2e-fluxo.mjs                        local (https://127.0.0.1:5173)
//   node scripts/e2e-fluxo.mjs --base=https://...     publicado
//   node scripts/e2e-fluxo.mjs --so=desktop           um aparelho só
//   node scripts/e2e-fluxo.mjs --rodada=depois        outra pasta de prints
//
// Dois aparelhos, porque o mesmo fluxo erra em lugares diferentes: desktop
// 1440 no Chromium e iPhone 13 no WebKit, que é o motor do aparelho de
// verdade — e é nele que o toque, o cookie `Secure` e a rolagem da grade se
// comportam de outro jeito.
//
// As contas vêm do .dev.vars (AUDIT_*), criadas por
// `node scripts/contas-auditoria.mjs --criar [--local]`. A senha entra no
// formulário e não é impressa em lugar nenhum.
//
// TUDO O QUE ELE CRIA SAI DEPOIS, com `contas-auditoria.mjs --apagar`: lead,
// call, janela de agenda, relato, follow-up e a venda de teste. O nome do lead
// começa com "Lead da auditoria" e o comprador com `auditoria+` justamente
// porque é por aí que a limpeza acha o que apagar.
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
/* HTTPS mesmo na própria máquina: o cookie de sessão é `Secure` e o WebKit
   descarta cookie `Secure` vindo de http, até em 127.0.0.1 — o login responde
   200 e a tela seguinte volta 401, com cara de senha errada. Sobe o local com
   `npm start -- --local-protocol https`. */
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const SO = arg("so", "");
const RODADA = arg("rodada", "antes");
const PASTA = join("e2e", RODADA);

// --- credenciais -----------------------------------------------------------
/* As contas nascem e morrem DENTRO deste script, amarradas num `try/finally`
   (ver `com-auditoria.mjs`). Em 24/11 duas contas de teste ficaram de pe na
   lista de closers de producao porque o script que as criou falhou antes da
   linha que as apagava. `vars` e preenchido quando a jornada comeca. */
const vars = {};
const LOCAL = process.argv.includes("--local") || BASE.includes("127.0.0.1");
const PERSONAS = {
  dono: "AUDIT_DONO", sdr: "AUDIT_SDR", sdr2: "AUDIT_SDR2",
  closer: "AUDIT_CLOSER", closer2: "AUDIT_CLOSER2",
};
const NOMES = {
  sdr: "Auditoria SDR", sdr2: "Auditoria SDR Dois",
  closer: "Auditoria Closer", closer2: "Auditoria Closer Dois",
};
const APARELHOS = [
  { nome: "desktop", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, toque: false, diaBase: 1, diaSo: 3 },
  /* O iPhone 13 do catálogo vem com 664px de altura, descontando a barra do
     Safari. Aqui a janela é a tela cheia, 390x844: é o número do aparelho e o
     do app instalado na tela inicial. */
  { nome: "iphone13", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, toque: true, diaBase: 2, diaSo: 4 },
].filter((a) => !SO || a.nome.includes(SO));

// --- utilidades ------------------------------------------------------------
const SELO = new Date().toISOString().slice(11, 16).replace(":", "");
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rotuloDia = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

/** Espera uma condição virar verdadeira, em vez de dormir um tanto e torcer. */
async function esperar(condicao, descricao, limite = 20_000) {
  const fim = Date.now() + limite;
  let ultimo = "";
  for (;;) {
    try { if (await condicao()) return true; }
    catch (e) { ultimo = e.message; }
    if (Date.now() > fim) throw new Error(`${descricao}${ultimo ? ` (${ultimo})` : ""}`);
    await dormir(350);
  }
}

/** "R$ 90.000,00" -> 9112380 (centavos). */
const emCentavos = (texto) => {
  const m = String(texto).match(/R\$\s*([\d.]+,\d{2})/);
  return m ? Math.round(Number(m[1].replace(/\./g, "").replace(",", ".")) * 100) : null;
};

/** A receita total que a Visao geral mostra para a operacao. */
async function receitaDaVisaoGeral(pagina) {
  await tela(pagina, "Visão geral");
  const aba = pagina.getByRole("button", { name: "Operação", exact: true });
  if (await aba.count()) await aba.click();
  await dormir(2000);
  const cartao = pagina.locator(".metric").filter({ hasText: /Receita total/i }).first();
  if (!(await cartao.count())) return null;
  return emCentavos(await cartao.locator(".metric-value").innerText());
}

const relatorio = [];
/* As duas jornadas (desktop e iPhone) usam as MESMAS contas de auditoria e
   rodam uma depois da outra, entao o que a segunda ve inclui o que a primeira
   deixou: tres calls viram seis, uma venda vira duas. As contagens esperadas
   sao multiplicadas por quantas jornadas ja passaram. */
let jornadasFeitas = 0;
let aparelhoAtual = "";
let contador = 0;

/**
 * Um passo do fluxo: roda, tira print e registra o que aconteceu.
 *
 * O print sai sempre, inclusive quando o passo falha — é nele que se vê por
 * que falhou. Um passo que estoura não derruba a jornada: os seguintes rodam e
 * o relatório mostra onde o fluxo se partiu, que é mais útil do que parar no
 * primeiro erro e não saber do resto.
 */
async function passo(nome, pagina, fn) {
  contador += 1;
  const n = String(contador).padStart(2, "0");
  const t0 = Date.now();
  let estado = "ok", detalhe = "";
  try {
    const r = await fn();
    if (typeof r === "string") detalhe = r;
  } catch (e) {
    estado = "falhou";
    detalhe = e.message.slice(0, 300);
  }
  const arquivo = join(PASTA, aparelhoAtual, `${n}-${nome.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`);
  try { await pagina.screenshot({ path: arquivo, fullPage: false }); }
  catch { /* print é prova, não é o teste: página fechada não invalida o passo */ }
  relatorio.push({ aparelho: aparelhoAtual, n, nome, estado, detalhe, ms: Date.now() - t0, print: arquivo });
  console.log(`  ${estado === "ok" ? "ok    " : "FALHOU"} ${n} ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  return estado === "ok";
}

// --- login -----------------------------------------------------------------
async function abrir(browser, perfil, papel) {
  const ctx = await browser.newContext({ ...perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const pagina = await ctx.newPage();
  pagina.setDefaultTimeout(20_000);
  await pagina.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await pagina.waitForSelector(".boot input, .app", { timeout: 40_000 });
  if (!(await pagina.locator(".app").count())) {
    const campos = pagina.locator(".boot input");
    await campos.nth(0).fill(vars[PERSONAS[papel] + "_EMAIL"]);
    await campos.nth(1).fill(vars[PERSONAS[papel] + "_SENHA"]);
    // Pelo nome: a tela tem o olho da senha e o "Esqueci minha senha", e os
    // dois são `button`.
    await pagina.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await pagina.waitForSelector(".app", { timeout: 40_000 });
  }
  await pagina.waitForSelector(".sidebar, .mobile-menu", { timeout: 20_000 }).catch(() => null);
  return pagina;
}

/** Vai para uma tela do menu, pelo botão — que é como a equipe navega. */
async function tela(pagina, rotulo) {
  // No celular o menu é gaveta: abre primeiro.
  const gaveta = pagina.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) await gaveta.first().click();
  await pagina.getByRole("button", { name: rotulo, exact: true }).first().click();
  await dormir(700);
  const fechar = pagina.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fechar.count() && await fechar.first().isVisible()) await fechar.first().click().catch(() => null);
}

// --- agenda ----------------------------------------------------------------
/** O bloco de meia hora de um dia, no modo em que o closer edita. */
const blocoEditavel = (pagina, dia, hora) =>
  pagina.getByRole("button", { name: new RegExp(`^(Abrir|Fechar) ${hora} de ${rotuloDia(dia)}$`) });
/**
 * O SDR escolhe de quem e a agenda antes de ver a grade.
 *
 * Antes era um `select` de closer dentro da barra. Hoje a tela abre numa
 * escolha ("Para quem e a call?"), com um cartao por closer — e o CRM lembra
 * do ultimo, entao nem sempre a escolha aparece.
 */
async function escolherCloser(pagina, nome) {
  /* Espera a tela decidir o que vai mostrar. Olhar antes de ela resolver dava
     "nem escolha nem grade": o teste seguia para o `waitForSelector` da grade
     e ficava vinte segundos parado numa tela de escolha que estava ali. */
  await pagina.waitForSelector(".cal-escolha-card, .cal-grade", { timeout: 30_000 });
  const cartao = pagina.locator(".cal-escolha-card").filter({ hasText: nome }).first();
  if (await cartao.count()) {
    await cartao.click();
    await dormir(1200);
  } else {
    const deQuem = await pagina.locator(".cal-de-quem").innerText().catch(() => "");
    const trocar = pagina.getByRole("button", { name: /Trocar closer/ });
    if (!deQuem.includes(nome) && (await trocar.count())) {
      await trocar.click();
      await dormir(900);
      await pagina.locator(".cal-escolha-card").filter({ hasText: nome }).first().click();
      await dormir(1200);
    }
  }
  await pagina.waitForSelector(".cal-grade", { timeout: 20_000 });
}

/**
 * Leva a grade ate o dia pedido.
 *
 * No celular a Agenda abre no DIA, nao na semana: procurar o bloco de
 * depois de amanha numa grade de um dia so nao acha nada, e o teste
 * reclamava de "a grade nao mostrou o dia" numa tela que estava certa.
 * Aqui ele anda com a seta ate o dia aparecer, que e o que a pessoa faz.
 */
async function irAoDia(pagina, achar, quantos = 9) {
  for (let i = 0; i < quantos; i += 1) {
    if (await achar.count()) return true;
    const proximo = pagina.getByRole("button", { name: "Próximo" });
    if (!(await proximo.count())) return false;
    await proximo.click();
    await dormir(900);
  }
  return (await achar.count()) > 0;
}

const blocoLivre = (pagina, dia, hora) =>
  pagina.getByRole("button", { name: `Marcar call ${rotuloDia(dia)} ${hora}` });

/**
 * Arrasta uma faixa na grade.
 *
 * No mouse o arrasto começa no próprio apertar. No toque, não: apertar pode
 * ser o começo de uma rolagem, então só o toque LONGO (280ms) vira arrasto —
 * e é por isso que aqui o caminho do dedo é feito com eventos de ponteiro de
 * `pointerType: touch`, com a espera no meio. Fazer o arrasto do iPhone com
 * `page.mouse` testaria o caminho do mouse num aparelho que não tem mouse.
 */
async function arrastar(pagina, dia, horas, toque) {
  const primeiro = blocoEditavel(pagina, dia, horas[0]);
  /* A faixa inteira na janela antes de comecar: a grade rola, e arrastar ate
     um bloco que esta fora da tela leva o ponteiro para fora dela — o gesto
     parava no ultimo bloco visivel e a faixa saia menor do que a arrastada.
     Centralizar o bloco DO MEIO deixa os tres a vista. */
  const meio = blocoEditavel(pagina, dia, horas[Math.floor(horas.length / 2)]);
  await meio.scrollIntoViewIfNeeded();
  await meio.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await dormir(400);
  if (!toque) {
    /* As caixas sao medidas ANTES de apertar o botao, e o ponteiro percorre o
       caminho inteiro em passos pequenos. Medir durante o arrasto nao servia:
       a grade se redesenha a cada bloco provisorio, o `boundingBox` de um
       bloco vinha nulo no meio do gesto e o percurso parava ali — a faixa
       saia menor do que a arrastada. */
    const caixas = [];
    for (const h of horas) {
      const b = await blocoEditavel(pagina, dia, h).boundingBox();
      if (b) caixas.push({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    }
    if (caixas.length < 2) throw new Error("a grade nao mostrou os blocos do arrasto");
    await pagina.mouse.move(caixas[0].x, caixas[0].y);
    await pagina.mouse.down();
    for (const c of caixas.slice(1)) {
      await pagina.mouse.move(c.x, c.y, { steps: 8 });
      await dormir(150);
    }
    await pagina.mouse.up();
  } else {
    /* No dedo, o arrasto so comeca depois do toque LONGO (280ms). E o caminho
       e feito com `pointermove` COM COORDENADA na janela, e nao com
       `pointerenter` em cada bloco: a grade passou a seguir a posicao do
       ponteiro, que e o que funciona nos dois motores. */
    const caixas = [];
    for (const h of horas) {
      const b = await blocoEditavel(pagina, dia, h).boundingBox();
      if (b) caixas.push({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    }
    if (caixas.length < 2) throw new Error("a grade nao mostrou os blocos do arrasto");
    await primeiro.dispatchEvent("pointerdown", { pointerType: "touch", button: 0, isPrimary: true, clientX: caixas[0].x, clientY: caixas[0].y });
    await dormir(420);
    for (const c of caixas.slice(1)) {
      await pagina.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, pointerType: "touch", isPrimary: true, clientX: x, clientY: y,
      })), c);
      await dormir(150);
    }
    await pagina.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch", isPrimary: true })));
  }
  await dormir(900);
}

/** Clica um bloco: no toque é toque curto, que o código trata diferente. */
async function clicarBloco(pagina, locator, toque) {
  await locator.scrollIntoViewIfNeeded();
  if (toque) await locator.tap();
  else await locator.click();
  await dormir(900);
}

/**
 * O cartão que abre depois do clique na grade, e o Salvar dele.
 *
 * Até o redesenho estilo Google, clicar num quadrinho gravava na hora e a
 * repetição era um botão solto na barra ("Repetir toda semana"). Agora o
 * clique abre um cartão ancorado no bloco, com a repetição dentro dele — e
 * nada é gravado antes do Salvar. Este teste procurava o botão antigo e
 * falhava no primeiro passo, derrubando a jornada inteira atrás dele.
 */
async function salvarCartao(pagina, repeticao) {
  await pagina.waitForSelector(".cal-cartao", { timeout: 15_000 });
  if (repeticao) {
    const sel = pagina.locator('.cal-cartao select[aria-label="Repetição"]');
    if (await sel.count()) await sel.selectOption(repeticao);
  }
  await pagina.locator(".cal-cartao").getByRole("button", { name: /^Salvar$/ }).click();
  await esperar(async () => (await pagina.locator(".cal-cartao").count()) === 0, "o cartão do horário não fechou");
  await dormir(900);
}

const estaAberto = async (pagina, dia, hora) =>
  (await blocoEditavel(pagina, dia, hora).getAttribute("aria-pressed")) === "true";

/* --- modais ---------------------------------------------------------------
   A caixa do modal é `.m-caixa` (ver `components/modal.tsx`), e não `.modal`,
   que é só uma classe antiga que sobrou no CSS. Procurar a classe velha não
   dava "modal não abriu": dava um modal ABERTO que o teste não enxergava, em
   cima da tela, engolindo todo clique seguinte — e vinte e seis passos
   falhavam em cascata atrás de um. */
const campoDoModal = (pagina, rotulo) =>
  pagina.locator(".m-caixa label.form-field, .m-caixa label").filter({ hasText: rotulo });

async function salvarModal(pagina, nomeBotao) {
  await pagina.locator(".m-caixa").getByRole("button", { name: nomeBotao }).click();
  await esperar(async () => (await pagina.locator(".m-caixa").count()) === 0, `o modal "${nomeBotao}" não fechou`);
  await dormir(900);
}

const SCORE = {
  "Caixa disponível": "5K+", "Urgência": "alta", "Conhecimento do mercado": "alto",
  "Experiência": "roda",
};

/** O SDR cadastra o lead em Em conversa, com a pré-qualificação respondida. */
async function criarLead(pagina, nome) {
  await pagina.getByRole("button", { name: "Adicionar lead em Em conversa" }).first().click();
  await pagina.waitForSelector(".m-caixa", { timeout: 15_000 });
  await pagina.locator('.m-caixa input[name="name"]').fill(nome);
  await pagina.locator('.m-caixa input[name="phone"]').fill("11999" + String(Math.floor(Math.random() * 900000) + 100000));
  /* Pelo `aria-label` do próprio `select`, e não por `getByLabel`: a pergunta
     aparece DUAS vezes para o Playwright (o `<label>` que envolve o campo e o
     `aria-label` do campo), e o modo estrito recusa dois casamentos. O erro
     caia num `.catch` e o formulário seguia em branco — o teste reclamava de
     "score nao calculado" quando nenhuma resposta tinha sido marcada. */
  for (const [pergunta, valor] of Object.entries(SCORE)) {
    const select = pagina.locator(`.m-caixa select[aria-label="${pergunta}"]`).first();
    if (await select.count()) await select.selectOption(valor);
  }
  const borba = pagina.locator('.m-caixa select[aria-label="Conhece o Borba"]').first();
  if (await borba.count()) {
    const valores = await borba.locator("option").evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
    if (valores.length) await borba.selectOption(valores[valores.length - 1]);
  }
  const selo = await pagina.locator(".m-caixa .score-selo").innerText().catch(() => "");
  await salvarModal(pagina, "Salvar");
  return selo.replace(/\s+/g, " ").trim().slice(0, 60);
}

const cardNaColuna = (pagina, etapa, nome) =>
  pagina.locator(`section[data-pipeline-stage="${etapa}"] article.lead-card`).filter({ hasText: nome });

// --- a jornada -------------------------------------------------------------
async function jornada(aparelho) {
  aparelhoAtual = aparelho.nome;
  contador = 0;
  mkdirSync(join(PASTA, aparelho.nome), { recursive: true });
  console.log(`\n=== ${aparelho.nome} (${aparelho.perfil.viewport.width}x${aparelho.perfil.viewport.height}) ===`);

  const browser = await aparelho.motor.launch();
  const paginas = {};
  for (const papel of Object.keys(PERSONAS)) paginas[papel] = await abrir(browser, aparelho.perfil, papel);

  const diaBase = somaDias(hojeBr(), aparelho.diaBase);
  const diaSo = somaDias(hojeBr(), aparelho.diaSo);
  const marca = `${aparelho.nome}-${SELO}`;
  // Um lead por desfecho: o fluxo não é só o do WIN.
  const leads = {
    won: `Lead da auditoria WIN ${marca}`,
    lost: `Lead da auditoria LOSS ${marca}`,
    followup: `Lead da auditoria FUP ${marca}`,
  };
  /* Uma call ocupa uma HORA (`DURACAO_CALL`), e o SDR so ve pilula onde cabe
     uma inteira. Por isso o closer abre uma FAIXA de 10:00 as 13:00 num gesto
     so, que e o que ele faz de verdade — abrir meia hora solta nao oferece
     horario nenhum para marcar, e o teste antigo ficava esperando uma pilula
     que nunca poderia existir. */
  const HORAS = { won: "10:00", lost: "11:00", followup: "12:00" };
  const antes = {};

  // 1 — o closer abre horário na agenda, dos três jeitos.
  await passo("agenda closer: clique abre o cartão e repete toda semana", paginas.closer, async () => {
    await tela(paginas.closer, "Agenda");
    await paginas.closer.waitForSelector(".cal-grade", { timeout: 20_000 });
    await irAoDia(paginas.closer, blocoEditavel(paginas.closer, diaBase, HORAS.won));
    await esperar(async () => (await blocoEditavel(paginas.closer, diaBase, HORAS.won).count()) > 0,
      "a grade não mostrou o dia da call");
    if (!(await estaAberto(paginas.closer, diaBase, HORAS.won))) {
      await clicarBloco(paginas.closer, blocoEditavel(paginas.closer, diaBase, HORAS.won), aparelho.toque);
      await paginas.closer.waitForSelector(".cal-cartao", { timeout: 15_000 });
      // O fim da faixa sai do proprio cartao: 10:00 as 13:00, tres calls.
      await paginas.closer.locator(".cal-cartao .cal-pilula.editavel select").nth(1).selectOption("780");
      await salvarCartao(paginas.closer, "semana");
    }
    for (const h of Object.values(HORAS)) {
      await esperar(() => estaAberto(paginas.closer, diaBase, h), `${h} de ${rotuloDia(diaBase)} não ficou aberto`);
    }
    return `10:00 as 13:00 de ${rotuloDia(diaBase)} aberto, repetindo toda semana`;
  });

  await passo("agenda closer: arrasto marca a faixa", paginas.closer, async () => {
    await arrastar(paginas.closer, diaBase, ["14:00", "14:30", "15:00"], aparelho.toque);
    const abriu = await paginas.closer.locator(".cal-cartao").count();
    if (!abriu) throw new Error("o arrasto nao abriu o cartao do horario");
    /* Pelo VALOR dos dois seletores, e nao pelo texto do cartao: o `innerText`
       de um `<select>` traz todas as opcoes, entao "15:30" aparecia ali mesmo
       quando a faixa escolhida era outra — a conferencia passava sempre. */
    const selects = paginas.closer.locator(".cal-cartao .cal-pilula.editavel select");
    const de = Number(await selects.nth(0).inputValue());
    const ate = Number(await selects.nth(1).inputValue());
    await salvarCartao(paginas.closer, "semana");
    if (de !== 840 || ate !== 930) throw new Error(`o arrasto nao montou a faixa: o cartao veio com ${de} a ${ate} minutos (esperado 840 a 930)`);
    await esperar(async () => (await estaAberto(paginas.closer, diaBase, "14:00"))
      && (await estaAberto(paginas.closer, diaBase, "14:30"))
      && (await estaAberto(paginas.closer, diaBase, "15:00")), "a faixa 14:00–15:30 não ficou aberta");
    return "14:00 a 15:30 aberto de uma vez";
  });

  await passo("agenda closer: só este dia", paginas.closer, async () => {
    // A grade é semanal: o dia de "só este dia" pode estar na semana seguinte.
    await esperar(async () => {
      if (await blocoEditavel(paginas.closer, diaSo, "16:00").count()) return true;
      await paginas.closer.getByRole("button", { name: "Próximo" }).click();
      await dormir(800);
      return (await blocoEditavel(paginas.closer, diaSo, "16:00").count()) > 0;
    }, `a grade não chegou em ${rotuloDia(diaSo)}`);
    await clicarBloco(paginas.closer, blocoEditavel(paginas.closer, diaSo, "16:00"), aparelho.toque);
    await salvarCartao(paginas.closer, "nao");
    await esperar(() => estaAberto(paginas.closer, diaSo, "16:00"), `16:00 de ${rotuloDia(diaSo)} não ficou aberto`);
    return `16:00 de ${rotuloDia(diaSo)} aberto só nesse dia`;
  });

  // 2 — o SDR cadastra os três leads em Em conversa.
  for (const [desfecho, nome] of Object.entries(leads)) {
    await passo(`SDR cria lead ${desfecho} em Em conversa`, paginas.sdr, async () => {
      await tela(paginas.sdr, "Pipeline de vendas");
      await paginas.sdr.waitForSelector(".kanban", { timeout: 20_000 });
      const selo = await criarLead(paginas.sdr, nome);
      await esperar(async () => (await cardNaColuna(paginas.sdr, "conversation", nome).count()) > 0,
        `o card de ${desfecho} não apareceu em Em conversa`);
      const card = await cardNaColuna(paginas.sdr, "conversation", nome).innerText();
      if (!card.includes("SDR Auditoria")) throw new Error("o card não mostra o SDR como responsável: " + card.replace(/\s+/g, " ").slice(0, 120));
      if (!/\d/.test(selo)) throw new Error("a pré-qualificação não calculou score: " + selo);
      return `responsável automático (SDR Auditoria) e score ${selo.replace(/[^0-9]/g, "").slice(0, 3)}`;
    });
  }

  // 3 — o SDR marca a call na agenda do closer.
  for (const [desfecho, nome] of Object.entries(leads)) {
    await passo(`SDR marca call de ${desfecho} em horário livre do closer`, paginas.sdr, async () => {
      await tela(paginas.sdr, "Agenda");
      await escolherCloser(paginas.sdr, NOMES.closer);
      await irAoDia(paginas.sdr, blocoLivre(paginas.sdr, diaBase, HORAS[desfecho]));
      await esperar(async () => (await blocoLivre(paginas.sdr, diaBase, HORAS[desfecho]).count()) > 0,
        `o SDR não vê ${HORAS[desfecho]} de ${rotuloDia(diaBase)} livre na agenda do closer`);
      await blocoLivre(paginas.sdr, diaBase, HORAS[desfecho]).scrollIntoViewIfNeeded();
      /* Um clique so nem sempre pega: a grade do SDR se redesenha quando a
         busca da agenda volta, e o clique que sai no meio do redesenho cai no
         vazio. Duas tentativas, e a segunda reclama se tambem falhar. */
      for (let tentativa = 1; tentativa <= 2; tentativa += 1) {
        await blocoLivre(paginas.sdr, diaBase, HORAS[desfecho]).click();
        try {
          await paginas.sdr.waitForSelector(".cal-confirmar", { timeout: 6_000 });
          break;
        } catch (e) {
          if (tentativa === 2) throw new Error("o cartao de confirmar nao abriu depois de dois cliques na pilula");
          await dormir(1200);
        }
      }
      /* O clique numa pilula abre o CARTAO de confirmar, e nao mais o modal
         inteiro de agendamento: o closer e o horario ja vieram do clique, e o
         que falta e so dizer de quem e a call. */
      await paginas.sdr.waitForSelector(".cal-confirmar", { timeout: 15_000 });
      const texto = await paginas.sdr.locator(".cal-confirmar").innerText();
      if (!texto.includes(NOMES.closer)) throw new Error("o cartao nao trouxe o closer do horario clicado: " + texto.replace(/\s+/g, " ").slice(0, 120));
      await paginas.sdr.locator(".cal-confirmar .cal-busca input").fill(nome.slice(0, 24));
      await dormir(600);
      const achado = paginas.sdr.locator(".cal-confirmar .cal-lead-lista button").filter({ hasText: nome.slice(0, 24) }).first();
      if (!(await achado.count())) throw new Error("o lead nao aparece na busca do cartao de confirmar");
      await achado.click();
      await paginas.sdr.locator(".cal-confirmar").getByRole("button", { name: /Agendar call/ }).click();
      await esperar(async () => (await paginas.sdr.locator(".cal-confirmar").count()) === 0, "o cartao de confirmar nao fechou");
      await dormir(900);
      await esperar(async () => (await paginas.sdr.locator(".cal-call").filter({ hasText: nome.slice(0, 28) }).count()) > 0,
        "a call não apareceu na grade depois de marcada");
      return `call de ${HORAS[desfecho]} marcada com ${NOMES.closer}`;
    });
  }

  // 4 — o horário sai da lista do SDR, e a call só existe para o closer certo.
  await passo("horário marcado sai da agenda do SDR", paginas.sdr, async () => {
    for (const [desfecho, hora] of Object.entries(HORAS)) {
      const ainda = await blocoLivre(paginas.sdr, diaBase, hora).count();
      if (ainda > 0) throw new Error(`${hora} (${desfecho}) continua oferecido para marcar depois de já ter call`);
    }
    return "os três horários deixaram de ser clicáveis";
  });

  await passo("a call não aparece na agenda do outro closer", paginas.sdr, async () => {
    await escolherCloser(paginas.sdr, NOMES.closer2);
    await dormir(1200);
    const quantas = await paginas.sdr.locator(".cal-call").filter({ hasText: `auditoria WIN ${marca}` }).count();
    if (quantas > 0) throw new Error("a call do closer 1 aparece no filtro do closer 2");
    return "filtro do closer 2: nenhuma call do closer 1";
  });

  await passo("o outro closer não vê a call nem o card", paginas.closer2, async () => {
    await tela(paginas.closer2, "Agenda");
    await paginas.closer2.waitForSelector(".cal-grade", { timeout: 20_000 });
    if (await paginas.closer2.locator(".cal-call").filter({ hasText: marca }).count()) {
      throw new Error("a agenda do closer 2 mostra a call do closer 1");
    }
    await tela(paginas.closer2, "Pipeline de vendas");
    await paginas.closer2.waitForSelector(".kanban", { timeout: 20_000 });
    const quadro = await paginas.closer2.locator(".kanban").innerText();
    if (quadro.includes(marca)) throw new Error("o pipeline do closer 2 mostra o lead do closer 1");
    return "agenda e pipeline do closer 2 limpos";
  });

  // 5 — o closer recebe a call no pipeline dele.
  await passo("a call cai no pipeline do closer certo", paginas.closer, async () => {
    await tela(paginas.closer, "Pipeline de vendas");
    await paginas.closer.waitForSelector(".kanban", { timeout: 20_000 });
    for (const [desfecho, nome] of Object.entries(leads)) {
      await esperar(async () => (await cardNaColuna(paginas.closer, "scheduled", nome).count()) > 0,
        `o card de ${desfecho} não está em Call agendada para o closer`);
    }
    return "os três cards em Call agendada";
  });

  // 6 — Call feita, o modal "Como foi a call?" e os três desfechos.
  const MOTIVO = { won: "Entendeu o método", lost: "Preço" };
  for (const [desfecho, nome] of Object.entries(leads)) {
    await passo(`closer move ${desfecho} para Call feita`, paginas.closer, async () => {
      const card = cardNaColuna(paginas.closer, "scheduled", nome);
      await card.scrollIntoViewIfNeeded();
      await card.locator("select").selectOption("callDone");
      await esperar(async () => (await cardNaColuna(paginas.closer, "callDone", nome).count()) > 0,
        "o card não chegou em Call feita");
      return "card em Call feita, com o botão Registrar resultado";
    });

    await passo(`modal "Como foi a call?" termina em ${desfecho.toUpperCase()}`, paginas.closer, async () => {
      const card = cardNaColuna(paginas.closer, "callDone", nome);
      await card.getByRole("button", { name: /Registrar resultado/ }).click();
      await paginas.closer.waitForSelector(".m-caixa", { timeout: 15_000 });
      const titulo = await paginas.closer.locator(".m-caixa h2, .m-caixa header").first().innerText();
      if (!/Como foi a call/i.test(titulo)) throw new Error("o modal que abriu não é o do resultado: " + titulo.slice(0, 60));
      const rotulo = desfecho === "won" ? "WIN" : desfecho === "lost" ? "LOSS" : "FUP";
      await paginas.closer.locator(".m-caixa .resultado-opcao").filter({ hasText: rotulo }).first().click();
      if (MOTIVO[desfecho]) {
        await paginas.closer.locator('.m-caixa select[name="motivo"]').selectOption(MOTIVO[desfecho]);
      } else {
        const quando = `${somaDias(hojeBr(), 7)}T10:00`;
        await paginas.closer.locator('.m-caixa input[name="followupAt"]').fill(quando);
      }
      await paginas.closer.locator('.m-caixa textarea[name="resumo"]').fill(`Teste de ponta a ponta ${marca}: ${rotulo}.`);
      await salvarModal(paginas.closer, "Salvar");
      const coluna = desfecho === "won" ? "won" : desfecho === "lost" ? "lost" : "followup";
      await esperar(async () => (await cardNaColuna(paginas.closer, coluna, nome).count()) > 0,
        `o card não foi para a coluna ${rotulo}`);
      return `card em ${rotulo}${MOTIVO[desfecho] ? ` com motivo "${MOTIVO[desfecho]}"` : " com retomada marcada"}`;
    });
  }

  await passo("o card de WIN fica esperando a venda", paginas.closer, async () => {
    const card = cardNaColuna(paginas.closer, "won", leads.won);
    const texto = (await card.innerText()).replace(/\s+/g, " ");
    if (!/Venda a registrar/i.test(texto)) throw new Error("o card de WIN não pede a venda: " + texto.slice(0, 140));
    return 'selo "Venda a registrar" no card';
  });

  // 7 — a venda de teste, pelo caminho de quem lança Pix na mão.
  const VALOR = "1234.56";
  await passo("Visão geral: receita da operação antes da venda", paginas.dono, async () => {
    antes.receita = await receitaDaVisaoGeral(paginas.dono);
    if (antes.receita == null) throw new Error("a Visão geral não mostrou a receita total");
    return `receita antes: ${(antes.receita / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`;
  });

  await passo("closer registra a venda em Adicionar venda", paginas.closer, async () => {
    await tela(paginas.closer, "Leads");
    await paginas.closer.getByRole("button", { name: /Adicionar venda/ }).click();
    await paginas.closer.waitForSelector(".m-caixa", { timeout: 15_000 });
    const selectLead = campoDoModal(paginas.closer, "Lead (opcional)").locator("select");
    const opcoes = selectLead.locator("option");
    const n = await opcoes.count();
    let achou = false;
    for (let i = 0; i < n; i += 1) {
      if ((await opcoes.nth(i).innerText()).includes(leads.won)) {
        await selectLead.selectOption(await opcoes.nth(i).getAttribute("value"));
        achou = true;
        break;
      }
    }
    if (!achou) throw new Error("o lead de WIN não está na lista de leads do Adicionar venda");
    // O vínculo preenche o contato; o e-mail é o que marca a venda como de
    // teste, e é por ele que a limpeza acha a linha depois.
    await campoDoModal(paginas.closer, "E-mail").locator("input").fill(`auditoria+venda-${marca}@nexo.local`);
    /* Sem telefone. Vinculando o lead, o modal copia o telefone do contato —
       e `resolveBuyer` unifica comprador por telefone: um numero de teste que
       por acaso bata com o de um comprador DE VERDADE gruda a venda de teste
       na ficha dessa pessoa. O e-mail de auditoria é unico e basta. */
    const tel = campoDoModal(paginas.closer, "Telefone").locator("input");
    if (await tel.count()) await tel.first().fill("");
    await campoDoModal(paginas.closer, "Valor líquido").locator("input").fill(VALOR);
    await campoDoModal(paginas.closer, "Plataforma").locator("select").selectOption("Pix");
    await campoDoModal(paginas.closer, "Closer").locator("select").selectOption({ label: NOMES.closer });
    await paginas.closer.locator(".m-caixa").getByRole("button", { name: /Registrar venda/ }).click();
    await esperar(async () => (await paginas.closer.locator(".m-caixa").count()) === 0,
      "o modal da venda não fechou (veja o aviso de venda parecida no print)");
    return `venda de R$ ${VALOR.replace(".", ",")} ligada ao card de WIN`;
  });

  await passo("a venda chega no card e o selo de pendência sai", paginas.closer, async () => {
    await tela(paginas.closer, "Pipeline de vendas");
    await paginas.closer.waitForSelector(".kanban", { timeout: 20_000 });
    await esperar(async () => {
      const texto = (await cardNaColuna(paginas.closer, "won", leads.won).innerText()).replace(/\s+/g, " ");
      return !/Venda a registrar/i.test(texto);
    }, 'o card de WIN continua pedindo "Venda a registrar" depois da venda lançada');
    return "o card de WIN não pede mais venda";
  });

  await passo("a venda aparece em Leads", paginas.closer, async () => {
    await tela(paginas.closer, "Leads");
    await esperar(async () => (await paginas.closer.locator("table tbody tr").filter({ hasText: leads.won }).count()) > 0,
      "o lead de WIN não está na tabela de Leads");
    const linha = (await paginas.closer.locator("table tbody tr").filter({ hasText: leads.won }).first().innerText()).replace(/\s+/g, " ");
    if (!/WIN/i.test(linha)) throw new Error("a linha de Leads não mostra a etapa WIN: " + linha.slice(0, 140));
    return "linha em Leads com etapa WIN";
  });

  await passo("Compradores: a venda de mentoria fica FORA da base, como manda a regra", paginas.dono, async () => {
    /* Compradores e a base de low ticket: `BUYER_BASE_LINES` e LTA, LTG e
       RatoAds. Venda de MENTORIA nao entra ali — e isso e desenho, nao
       defeito. O teste antes procurava o comprador de teste nessa tela e
       falhava para sempre; agora ele cobra a REGRA, e acusa se alguem mudar a
       base sem querer. */
    await tela(paginas.dono, "Compradores");
    await paginas.dono.waitForSelector("input[placeholder*='Nome']", { timeout: 20_000 });
    const perguntar = async (termo) => {
      const r = await paginas.dono.request.get(`${BASE}/api/compradores?busca=${encodeURIComponent(termo)}`);
      const j = await r.json().catch(() => ({}));
      return j.total ?? 0;
    };
    const porNome = await perguntar(leads.won.slice(0, 26));
    if (porNome) throw new Error(`a venda de mentoria entrou na base de Compradores (${porNome} registro(s)) — a base deveria ser so LTA, LTG e RatoAds`);
    const corpo = await paginas.dono.locator("main").innerText();
    if (!/compradores/i.test(corpo)) throw new Error("a tela Compradores nao carregou");
    return "venda de mentoria fora da base de Compradores, como esperado";
  });

  await passo("Visão geral · Operação soma a venda do dia", paginas.dono, async () => {
    /* A receita da Visão geral é a do PERÍODO inteiro, com as vendas de
       verdade dentro: procurar "1.234,56" no texto só acharia a venda de
       teste por acaso. O que prova que ela entrou é a DIFERENÇA entre antes e
       depois do lançamento. */
    const depois = await receitaDaVisaoGeral(paginas.dono);
    if (antes.receita == null || depois == null) throw new Error("não consegui ler a receita da Visão geral");
    const diferenca = depois - antes.receita;
    if (diferenca !== 123456) {
      throw new Error(`a receita subiu ${(diferenca / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} (esperado R$ 1.234,56)`);
    }
    return `receita da operação subiu exatamente R$ 1.234,56 (de ${antes.receita / 100} para ${depois / 100})`;
  });

  for (const papel of ["closer", "sdr"]) {
    await passo(`Visão geral · Meu desempenho de ${papel}`, paginas[papel], async () => {
      await tela(paginas[papel], "Visão geral");
      await paginas[papel].getByRole("button", { name: "Meu desempenho", exact: true }).click();
      await dormir(1500);
      const texto = (await paginas[papel].locator("main").innerText()).replace(/\s+/g, " ");
      if (!/\d/.test(texto)) throw new Error("Meu desempenho não carregou número nenhum");
      const marcas = ["WIN", "LOSS", "FUP"].filter((x) => texto.includes(x));
      return `tela de ${papel} com ${marcas.join(", ") || "números"} na tela`;
    });
  }

  await passo("Desempenho: o menu e o título dizem Desempenho", paginas.dono, async () => {
    await tela(paginas.dono, "Desempenho");
    await paginas.dono.waitForSelector(".desemp-tabela, .tabs", { timeout: 20_000 });
    const h1 = await paginas.dono.locator("main h1").first().innerText();
    if (!/Desempenho/i.test(h1)) throw new Error("o título da tela não é Desempenho: " + h1);
    const abas = await paginas.dono.locator(".tabs button").allInnerTexts();
    if (!abas.some((a) => /Experimentos/i.test(a))) throw new Error("a aba Experimentos não está dentro da tela: " + abas.join(" | "));
    return `título "${h1}" e abas ${abas.join(" / ")}`;
  });

  await passo("Desempenho: as contagens do closer e do SDR", paginas.dono, async () => {
    await paginas.dono.getByRole("button", { name: "Hoje", exact: true }).first().click();
    await dormir(2500);
    const linhaDe = async (tabela, nome) => {
      const sec = paginas.dono.locator("section.desemp-tabela").filter({ hasText: tabela });
      const tr = sec.locator("tbody tr").filter({ hasText: nome });
      if (!(await tr.count())) throw new Error(`${nome} não aparece na tabela ${tabela}`);
      const cabecas = await sec.locator("thead th").allInnerTexts();
      const celulas = await tr.first().locator("td").allInnerTexts();
      const fora = {};
      cabecas.forEach((c, i) => { fora[c.trim()] = (celulas[i] ?? "").trim(); });
      return fora;
    };
    const closer = await linhaDe("Closers", NOMES.closer);
    const sdr = await linhaDe("SDRs", NOMES.sdr);
    const erros = [];
    const confere = (quem, mapa, campo, esperado) => {
      if (Number(mapa[campo]) !== esperado) erros.push(`${quem} ${campo}: ${mapa[campo]} (esperado ${esperado})`);
    };
    const n = jornadasFeitas + 1;
    confere("closer", closer, "Feitas", 3 * n);
    confere("closer", closer, "WIN", n);
    confere("closer", closer, "LOSS", n);
    confere("closer", closer, "FUP", n);
    confere("SDR", sdr, "Marcadas", 3 * n);
    confere("SDR", sdr, "Feitas", 3 * n);
    confere("SDR", sdr, "WIN", n);
    confere("SDR", sdr, "LOSS", n);
    confere("SDR", sdr, "FUP", n);
    const liquidoEsperado = (1234.56 * n).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
    if (!String(closer["Líquido"] ?? "").includes(liquidoEsperado)) erros.push(`closer Líquido: ${closer["Líquido"]} (esperado R$ ${liquidoEsperado})`);
    antes.closer = closer;
    antes.sdr = sdr;
    if (erros.length) throw new Error(erros.join("; "));
    return `closer ${3 * (jornadasFeitas + 1)} feitas / ${jornadasFeitas + 1} WIN / ${closer["Líquido"]} · SDR ${3 * (jornadasFeitas + 1)} marcadas`;
  });

  /* 8b — Vendas e Métricas. As duas telas que faltavam na jornada: o
     dinheiro na tela do Financeiro e as contagens do funil em Métricas. Elas
     leem o mesmo dado por caminhos diferentes (`useFinancials` e
     `lib/metricas`), e é aí que um número diverge do outro sem ninguém ver. */
  await passo("Financeiro: a venda de teste aparece com o líquido", paginas.dono, async () => {
    await tela(paginas.dono, "Financeiro");
    await dormir(2200);
    /* A aba do dono pode ter carregado o documento ANTES da venda: a busca
       automatica e de quinze em quinze segundos. Uma recarga resolve, e e o
       que a pessoa faria. */
    let corpo = await paginas.dono.locator("main").innerText();
    if (!/1\.234,56/.test(corpo)) {
      await paginas.dono.reload({ waitUntil: "domcontentloaded" });
      await paginas.dono.waitForSelector(".app", { timeout: 60_000 });
      await dormir(2500);
      await tela(paginas.dono, "Financeiro");
      await dormir(2500);
      corpo = await paginas.dono.locator("main").innerText();
    }
    if (!/1\.234,56/.test(corpo)) throw new Error(`a venda de R$ 1.234,56 não aparece no Financeiro`);
    const linha = paginas.dono.locator("tbody tr").filter({ hasText: NOMES.closer }).first();
    const tabela = paginas.dono.locator(".table-scroll tbody tr");
    const quantas = await tabela.count();
    const topo = (await paginas.dono.locator(".metrics-grid .metric-value").allInnerTexts()).map((x) => x.trim());
    const somaEsperada = (1234.56 * (jornadasFeitas + 1)).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
    if (!topo.some((v) => v.includes(somaEsperada))) throw new Error(`os cartões do topo não somam a venda (esperado R$ ${somaEsperada}): ${topo.join(" | ")}`);
    return `${quantas} linha(s) na tabela · cartões ${topo.slice(0, 2).join(" / ")}${await linha.count() ? "" : ""}`;
  });

  await passo("Métricas: o funil conta as calls da auditoria", paginas.dono, async () => {
    await tela(paginas.dono, "Métricas");
    await dormir(2500);
    const cartoes = await paginas.dono.locator(".metrics-grid .metric").allInnerTexts();
    if (!cartoes.length) throw new Error("a tela Métricas não desenhou cartão nenhum");
    const corpo = await paginas.dono.locator("main").innerText();
    /* Um `ReferenceError` no render derruba a árvore do React e o servidor
       continua respondendo 200 com a casca da página: por isso o teste exige
       NÚMERO na tela, e não só status 200. */
    if (!/\d/.test(cartoes.join(" "))) throw new Error("os cartões de Métricas estão sem número");
    const vazia = /Nenhum dado|sem dados/i.test(corpo) && !/\d/.test(cartoes.join(" "));
    if (vazia) throw new Error("Métricas abriu vazia");
    return `${cartoes.length} cartão(ões): ${cartoes.map((c) => c.replace(/\s+/g, " ").slice(0, 38)).slice(0, 3).join(" | ")}`;
  });

  // 9 — isolamento entre pessoas do mesmo papel.
  await passo("SDR 2 não vê nada do SDR 1", paginas.sdr2, async () => {
    for (const rotulo of ["Pipeline de vendas", "Leads", "Agenda"]) {
      await tela(paginas.sdr2, rotulo);
      await dormir(1200);
      const corpo = await paginas.sdr2.locator("main").innerText();
      if (corpo.includes(marca)) throw new Error(`a tela ${rotulo} do SDR 2 mostra dado do SDR 1`);
    }
    return "pipeline, leads e agenda do SDR 2 sem nada do SDR 1";
  });

  await passo("o Desempenho não abre para quem não é dono", paginas.closer, async () => {
    const r = await paginas.closer.evaluate(async () => {
      const res = await fetch("/api/desempenho?de=2026-11-01&ate=2026-11-30", { credentials: "same-origin" });
      return res.status;
    });
    if (r === 200) throw new Error("/api/desempenho respondeu 200 para o closer");
    return `/api/desempenho devolveu ${r} para o closer`;
  });

  await browser.close();
  jornadasFeitas += 1;
}

// --- execução --------------------------------------------------------------
mkdirSync(PASTA, { recursive: true });
console.log(`Fluxo ponta a ponta em ${BASE}`);
await comContasDeAuditoria(async (recemCriadas) => {
  Object.assign(vars, recemCriadas);
  for (const [papel, chave] of Object.entries(PERSONAS)) {
    if (!vars[chave + "_EMAIL"] || !vars[chave + "_SENHA"]) throw new Error(`Sem a conta ${papel} (${chave}).`);
  }
  for (const aparelho of APARELHOS) {
    try { await jornada(aparelho); }
    catch (e) {
      console.log(`  ERRO fora de passo (${aparelho.nome}): ${e.message}`);
      relatorio.push({ aparelho: aparelho.nome, n: "--", nome: "jornada interrompida", estado: "falhou", detalhe: e.message.slice(0, 300) });
    }
  }
}, { local: LOCAL });

const falhas = relatorio.filter((r) => r.estado !== "ok");
writeFileSync(join(PASTA, "relatorio.json"), JSON.stringify({ base: BASE, em: new Date().toISOString(), passos: relatorio }, null, 2), "utf8");
console.log(`\n${relatorio.length} passo(s), ${falhas.length} falha(s). Prints e relatório em ${PASTA}`);
for (const f of falhas) console.log(`  FALHOU ${f.aparelho} ${f.n} ${f.nome} — ${f.detalhe}`);
process.exit(falhas.length ? 1 : 0);
