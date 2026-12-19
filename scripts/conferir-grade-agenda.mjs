// O acabamento da grade da Agenda, MEDIDO e não só fotografado.
//
// Cinco coisas que os prints do Gui mostraram em 02/12, todas na visão Semana:
//
//   1. a sigla do dia (DOM, SEG…) cortada no topo quando a grade rola;
//   2. o rótulo "00:00" escondido atrás do cabeçalho fixo;
//   3. o bloco "Disponível" FATIADO, com as linhas da grade passando por
//      dentro a cada meia hora;
//   4. a barra de rolagem por cima da coluna de sábado, que ficava mais
//      estreita que as outras seis;
//   5. o dia passado tão escurecido que o bloco ficava ilegível.
//
// Print não prova nenhuma das cinco: todas são questão de geometria e de cor
// computada. Então aqui cada uma tem uma MEDIDA, e o print fica como prova do
// que a medida disse.
//
//   node scripts/conferir-grade-agenda.mjs
//   node scripts/conferir-grade-agenda.mjs --so=1440
import { chromium, devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const PASTA = join("auditoria-celular", "grade");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const TELAS = [
  { nome: "1920", motor: chromium, toque: false, perfil: { viewport: { width: 1920, height: 947 } } },
  { nome: "1440", motor: chromium, toque: false, perfil: { viewport: { width: 1440, height: 900 } } },
  { nome: "390", motor: webkit, toque: true, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
].filter((t) => !SO || t.nome === SO);

/* A faixa de teste: amanhã, 14:00 às 17:00. Três horas seguidas são seis
   quadrinhos de meia hora — é nelas que a emenda aparecia. */
const DIA = somaDias(hojeBr(), 1);

async function acionar(p, loc, toque) {
  if (toque) { await loc.tap(); await dormir(200); return; }
  await loc.scrollIntoViewIfNeeded();
  await dormir(200);
  await loc.click();
}

async function entrar(browser, perfil, vars, chave) {
  const ctx = await browser.newContext({ ...perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('nexo-ativacao-vista', new Date().toISOString());
      localStorage.setItem('nexo-convite-push-nao', '2');
    } catch { /* sem armazenamento */ }
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40_000);
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 60_000 });
  }
  await dormir(2000);
  return { ctx, p };
}

async function irParaAgenda(p, toque) {
  const gaveta = p.locator(".icon-btn.mobile-menu");
  if (await gaveta.count() && await gaveta.first().isVisible()) { await acionar(p, gaveta.first(), toque); await dormir(600); }
  await acionar(p, p.getByRole("button", { name: "Agenda", exact: true }).first(), toque);
  await dormir(1400);
  const fundo = p.locator(".sidebar-fundo, .sidebar-overlay");
  if (await fundo.count() && await fundo.first().isVisible()) await fundo.first().tap().catch(() => null);
  await dormir(1500);
}

/**
 * As cinco medidas, lidas do navegador.
 *
 * Tudo numa ida só: cada `evaluate` custa um salto de processo, e medir cinco
 * coisas em cinco chamadas dava cinco estados diferentes da mesma tela quando
 * uma animação estava em curso.
 */
const medir = (p, dia) => p.evaluate((diaAlvo) => {
  const grade = document.querySelector(".cal-grade");
  if (!grade) return { erro: "sem grade na tela" };
  const cabeca = document.querySelector(".cal-cabeca-dia");
  const canto = document.querySelector(".cal-canto");
  const sigla = cabeca?.querySelector("span");
  const numero = cabeca?.querySelector("strong");
  const rGrade = grade.getBoundingClientRect();
  const rCabeca = cabeca?.getBoundingClientRect();
  const rSigla = sigla?.getBoundingClientRect();
  const rNumero = numero?.getBoundingClientRect();

  /* 1. A SIGLA E O NÚMERO cabem dentro do cabeçalho? Cortado é a caixa do
     texto passando da borda de baixo ou de cima do cabeçalho. */
  const dentro = (r, pai, folga = 0.5) => !!r && !!pai && r.top >= pai.top - folga && r.bottom <= pai.bottom + folga;

  /* 2. O "00:00" tem de começar ABAIXO do cabeçalho. O rótulo mora num `b`
     dentro do segundo `span` da coluna das horas (o primeiro é o fuso). */
  const horas = [...document.querySelectorAll(".cal-horas > span")];
  const primeiraHora = horas[1]?.querySelector("b");
  const rPrimeira = primeiraHora?.getBoundingClientRect();

  /* 3. O BLOCO DISPONÍVEL: fatiado é linha desenhada por dentro da faixa.
     O que se lê é a borda de cima de um bloco do MEIO e se o fundo ainda tem
     textura (`repeating-linear-gradient`). */
  const disponiveis = [...document.querySelectorAll(`.cal-coluna .cal-bloco.disponivel`)]
    .filter((b) => b.dataset.dia === diaAlvo);
  const doMeio = disponiveis.find((b) => !b.classList.contains("faixa-inicio") && !b.classList.contains("faixa-fim"));
  const csMeio = doMeio ? getComputedStyle(doMeio) : null;
  const csPrimeiro = disponiveis[0] ? getComputedStyle(disponiveis[0]) : null;

  /* 4. AS SETE COLUNAS: larguras iguais, e a última inteira dentro da caixa
     que rola (a barra de rolagem não pode comer a coluna). */
  const colunas = [...document.querySelectorAll(".cal-coluna")].map((c) => c.getBoundingClientRect().width);
  const ultima = document.querySelector(".cal-coluna:last-child")?.getBoundingClientRect();
  const temRolagem = grade.scrollHeight > grade.clientHeight;

  /* 5. DIA PASSADO: a opacidade computada do bloco disponível dele. */
  const passado = document.querySelector(".cal-coluna.passado .cal-bloco.disponivel");
  const opacidadePassado = passado ? Number(getComputedStyle(passado).opacity) : null;

  return {
    rolagem: grade.scrollTop,
    siglaDentro: dentro(rSigla, rCabeca), numeroDentro: dentro(rNumero, rCabeca),
    siglaTexto: sigla?.textContent?.trim() || "",
    alturaCabeca: rCabeca ? Math.round(rCabeca.height) : null,
    alturaCanto: canto ? Math.round(canto.getBoundingClientRect().height) : null,
    cabecaOpaca: cabeca ? getComputedStyle(cabeca).backgroundColor : null,
    /* Quem está desenhado no ponto do meio da sigla? Se for o cabeçalho (ou
       algo dentro dele), nada da grade passa por cima. */
    noPontoDaSigla: rSigla ? (() => {
      const e = document.elementFromPoint(Math.round(rSigla.left + rSigla.width / 2), Math.round(rSigla.top + rSigla.height / 2));
      return e ? (cabeca.contains(e) ? "cabeçalho" : (e.className || e.tagName)) : null;
    })() : null,
    primeiraHoraTexto: primeiraHora?.textContent?.trim() || "",
    primeiraHoraAbaixoDoCabeca: !!rPrimeira && !!rCabeca && rPrimeira.top >= rCabeca.bottom - 0.5,
    primeiraHoraVisivel: !!rPrimeira && rPrimeira.top >= rGrade.top - 0.5 && rPrimeira.height > 0,
    blocosDisponiveis: disponiveis.length,
    bordaDoMeio: csMeio ? csMeio.borderTopColor : null,
    fundoDoMeio: csMeio ? csMeio.backgroundImage : null,
    fundoDoPrimeiro: csPrimeiro ? csPrimeiro.backgroundImage : null,
    zDoMeio: csMeio ? csMeio.zIndex : null,
    colunas: colunas.map((w) => Math.round(w * 10) / 10),
    ultimaDentro: !!ultima && ultima.right <= rGrade.right + 0.5,
    temRolagem,
    opacidadePassado,
  };
}, dia);

/** Libera 14:00–17:00 no dia de teste, pela grade, como o closer faz. */
async function liberar(p, toque) {
  await p.locator('select[aria-label="Visualização"]').selectOption("dia");
  await dormir(800);
  await p.getByRole("button", { name: "Hoje" }).first().click();
  await dormir(600);
  await acionar(p, p.getByRole("button", { name: "Próximo" }).first(), toque);
  await dormir(1400);
  const bloco = p.locator(`.cal-bloco.editavel[data-dia="${DIA}"][data-hora="14:00"]`);
  if (!(await bloco.count())) throw new Error(`não achei o quadrinho de 14:00 em ${DIA}`);
  await acionar(p, bloco.first(), toque);
  await dormir(900);
  const cartao = p.locator(".cal-cartao");
  await cartao.locator(".cal-pilulas select").nth(1).selectOption(String(17 * 60));
  await dormir(300);
  await cartao.locator('select[aria-label="Repetição"]').selectOption("nao");
  await dormir(300);
  await acionar(p, cartao.getByRole("button", { name: /Salvar/ }).first(), toque);
  await dormir(2600);
}

mkdirSync(PASTA, { recursive: true });

await comContasDeAuditoria(async (vars) => {
  for (const t of TELAS) {
    console.log(`\n--- ${t.nome} ---`);
    const browser = await t.motor.launch();
    try {
      const { p } = await entrar(browser, t.perfil, vars, "AUDIT_CLOSER");
      await irParaAgenda(p, t.toque);
      await liberar(p, t.toque);

      /* A visão SEMANA é a dos prints: é nela que as sete colunas e a barra de
         rolagem convivem. No celular ela existe igual, só mais apertada. */
      await p.locator('select[aria-label="Visualização"]').selectOption("semana");
      await dormir(2200);

      for (const onde of ["topo", "meio"]) {
        await p.locator(".cal-grade").evaluate((el, qual) => {
          el.scrollTop = qual === "topo" ? 0 : Math.round((el.scrollHeight - el.clientHeight) / 2);
        }, onde);
        await dormir(700);
        const m = await medir(p, DIA);
        if (m.erro) { falha(`${t.nome} ${onde}: ${m.erro}`); continue; }
        await p.screenshot({ path: join(PASTA, `${t.nome}-${onde}.png`) });

        const quando = `${t.nome} ${onde} (scroll ${Math.round(m.rolagem)}px)`;

        // 1. cabeçalho
        if (m.siglaDentro && m.numeroDentro) ok(`${quando}: cabeçalho inteiro — "${m.siglaTexto}" e o número dentro dos ${m.alturaCabeca}px`);
        else falha(`${quando}: cabeçalho corta (sigla dentro ${m.siglaDentro}, número dentro ${m.numeroDentro}, altura ${m.alturaCabeca}px)`);
        if (m.alturaCabeca === m.alturaCanto) ok(`${quando}: cabeçalho e canto das horas com a mesma altura (${m.alturaCabeca}px)`);
        else falha(`${quando}: cabeçalho ${m.alturaCabeca}px e canto ${m.alturaCanto}px — a grade sai desalinhada`);
        if (m.noPontoDaSigla === "cabeçalho") ok(`${quando}: nada da grade passa por cima da sigla`);
        else falha(`${quando}: em cima da sigla está "${m.noPontoDaSigla}"`);

        // 2. o rótulo 00:00
        if (onde === "topo") {
          if (m.primeiraHoraTexto !== "00:00") falha(`${quando}: a primeira hora é "${m.primeiraHoraTexto}", e não 00:00`);
          else if (m.primeiraHoraAbaixoDoCabeca && m.primeiraHoraVisivel) ok(`${quando}: "00:00" inteiro, abaixo do cabeçalho`);
          else falha(`${quando}: "00:00" encostado ou escondido (abaixo ${m.primeiraHoraAbaixoDoCabeca}, visível ${m.primeiraHoraVisivel})`);
        }

        // 3. a faixa é um bloco só
        if (!m.blocosDisponiveis) falha(`${quando}: nenhum bloco disponível em ${DIA} para medir`);
        else {
          const semTextura = m.fundoDoMeio === "none" && m.fundoDoPrimeiro === "none";
          const bordaInvisivel = /rgba\(0, 0, 0, 0\)|transparent/.test(String(m.bordaDoMeio));
          if (semTextura) ok(`${quando}: disponível é cor sólida (${m.blocosDisponiveis} quadrinhos na faixa)`);
          else falha(`${quando}: o disponível ainda tem textura — ${m.fundoDoMeio}`);
          if (bordaInvisivel) ok(`${quando}: nenhuma linha da grade por dentro da faixa`);
          else falha(`${quando}: a faixa é cortada por dentro — borda ${m.bordaDoMeio}`);
        }

        // 4. as colunas
        const larguras = [...new Set(m.colunas)];
        if (m.colunas.length === 7 && larguras.length === 1) ok(`${quando}: 7 colunas de ${larguras[0]}px`);
        else falha(`${quando}: colunas desiguais — ${JSON.stringify(m.colunas)}`);
        if (m.ultimaDentro) ok(`${quando}: a última coluna cabe inteira${m.temRolagem ? " (com barra de rolagem na tela)" : ""}`);
        else falha(`${quando}: a última coluna passa da borda da grade`);

        // 5. dia passado
        if (m.opacidadePassado === null) ok(`${quando}: nenhum dia passado com horário nesta semana`);
        else if (m.opacidadePassado >= 0.5) ok(`${quando}: bloco do dia passado legível (opacidade ${m.opacidadePassado})`);
        else falha(`${quando}: bloco do dia passado quase invisível (opacidade ${m.opacidadePassado})`);
      }
    } catch (e) {
      falha(`${t.nome}: ERRO ${String(e.message).slice(0, 700)}`);
    }
    await browser.close();
  }
});

console.log(`\nprints em ${PASTA}/`);
if (!falhas.length) console.log("A grade está inteira nas três larguras.");
else console.log(`${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
