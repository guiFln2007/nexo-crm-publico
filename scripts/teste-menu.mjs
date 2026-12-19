// O menu lateral, conferido onde ele quebrou.
//
// Em 1920 o hambúrguer do cabeçalho abria uma SEGUNDA barra translúcida por
// cima do conteúdo — os itens do menu misturados com o donut e os cards de
// número. Aqui o teste pergunta, em cada largura, as três coisas que importam:
//
//   1. quantos controles de menu existem (tem de ser UM)
//   2. a barra fica AO LADO do conteúdo ou POR CIMA dele
//   3. quando é gaveta, ela é opaca e escurece o fundo
//
// E grava vídeo das aberturas, porque "não vejo animação nenhuma" só se
// responde olhando o movimento.
//
//   node scripts/teste-menu.mjs --base=https://...
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, renameSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");
const PASTA = join("auditoria-celular", "menu");
mkdirSync(PASTA, { recursive: true });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const anota = (ok, texto) => { console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto); };

await comContasDeAuditoria(async (vars) => {
  const TELAS = [
    { nome: "1920", motor: chromium, perfil: { viewport: { width: 1920, height: 947 } }, pc: true },
    { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, pc: true, video: true },
    { nome: "768", motor: chromium, perfil: { viewport: { width: 768, height: 1024 } }, pc: false },
    { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, pc: false, video: true },
  ];

  for (const t of TELAS) {
    const browser = await t.motor.launch();
    const ctx = await browser.newContext({
      ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      ...(t.video ? { recordVideo: { dir: PASTA, size: t.perfil.viewport } } : {}),
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    console.log(`\n${t.nome} (${t.pc ? "PC" : "gaveta"})`);
    try {
      await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
      if (!(await p.locator(".app").count())) {
        const c = p.locator(".boot input");
        await c.nth(0).fill(vars.AUDIT_DONO_EMAIL);
        await c.nth(1).fill(vars.AUDIT_DONO_SENHA);
        await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
        await p.waitForSelector(".app", { timeout: 45_000 });
      }
      await dormir(2500);

      const controles = await p.evaluate(() => {
        const visivel = (s) => {
          const el = document.querySelector(s);
          return !!el && el.offsetWidth > 0 && el.offsetHeight > 0;
        };
        return { hamburguer: visivel(".topbar .mobile-menu"), recolher: visivel(".sidebar-collapse") };
      });
      const quantos = (controles.hamburguer ? 1 : 0) + (controles.recolher ? 1 : 0);
      anota(quantos === 1, `um controle de menu só (hambúrguer: ${controles.hamburguer}, recolher: ${controles.recolher})`);
      if (t.pc) anota(controles.recolher && !controles.hamburguer, "no PC o controle é o de recolher");
      else anota(controles.hamburguer && !controles.recolher, "no celular/tablet o controle é o hambúrguer");

      await p.screenshot({ path: join(PASTA, `${t.nome}-fechado.png`) });

      /* A ANIMAÇÃO ACONTECEU? Medida por evento, nunca por retângulo: no
         WebKit o `getBoundingClientRect` devolve o valor final enquanto a
         transformação roda na GPU, e uma medição assim dizia "saltou" numa
         animação que estava rodando. */
      const mov = await p.evaluate(async (pc) => {
        const s = document.querySelector(".sidebar");
        const botao = document.querySelector(pc ? ".sidebar-collapse" : ".topbar .mobile-menu");
        if (!botao) return { comecou: false, duracao: 0, props: [] };
        const props = [];
        let t0 = 0, t1 = 0;
        const aoComecar = (e) => { if (!t0) t0 = performance.now(); props.push(e.propertyName); };
        const aoTerminar = () => { t1 = performance.now(); };
        s.addEventListener("transitionstart", aoComecar);
        s.addEventListener("transitionend", aoTerminar);
        botao.click();
        await new Promise((r) => setTimeout(r, 700));
        s.removeEventListener("transitionstart", aoComecar);
        s.removeEventListener("transitionend", aoTerminar);
        return { comecou: !!t0, duracao: t0 && t1 ? Math.round(t1 - t0) : 0, props: [...new Set(props)] };
      }, t.pc);
      anota(mov.comecou && mov.duracao >= 120 && mov.duracao <= 420,
        `a abertura é animada: ${mov.duracao}ms em ${mov.props.join(", ") || "nada"}`);
      /* Volta ao estado fechado para o resto do teste. No celular o Esc é
         mais confiável do que clicar de novo no hambúrguer: com a gaveta
         aberta ele fica atrás dela. */
      if (t.pc) await p.evaluate(() => document.querySelector(".sidebar-collapse")?.click());
      else await p.keyboard.press("Escape");
      await dormir(700);

      if (t.pc) {
        // Recolher e abrir: o conteúdo acompanha, nada fica por baixo.
        const antes = await p.evaluate(() => {
          const s = document.querySelector(".sidebar").getBoundingClientRect();
          const c = document.querySelector(".shell").getBoundingClientRect();
          return { menu: Math.round(s.width), conteudoComeca: Math.round(c.left) };
        });
        await p.locator(".sidebar-collapse").click();
        await dormir(600);
        const depois = await p.evaluate(() => {
          const s = document.querySelector(".sidebar").getBoundingClientRect();
          const c = document.querySelector(".shell").getBoundingClientRect();
          const main = document.querySelector("main")?.getBoundingClientRect();
          return {
            menu: Math.round(s.width), conteudoComeca: Math.round(c.left),
            sobrepoe: !!main && main.left < s.right - 2,
          };
        });
        anota(depois.menu < antes.menu, `recolheu de ${antes.menu}px para ${depois.menu}px`);
        anota(depois.conteudoComeca < antes.conteudoComeca, `o conteúdo acompanhou (${antes.conteudoComeca}px → ${depois.conteudoComeca}px)`);
        anota(!depois.sobrepoe, "nada do conteúdo fica por baixo do menu");
        await p.screenshot({ path: join(PASTA, `${t.nome}-trilho.png`) });

        // No trilho, o nome aparece no hover.
        await p.locator(".sidebar .nav-item").nth(1).hover();
        await dormir(400);
        const dica = await p.evaluate(() => {
          const el = document.querySelectorAll(".sidebar .nav-item")[1];
          return getComputedStyle(el, "::after").content;
        });
        anota(dica && dica !== "none" && dica !== "normal", `o nome aparece ao passar o mouse (${(dica || "").slice(0, 28)})`);
        await p.screenshot({ path: join(PASTA, `${t.nome}-trilho-hover.png`) });

        /* O que o print do Gui mostrou quebrado no trilho, item por item. */
        const trilho = await p.evaluate(() => {
          const px = (s) => Math.round(parseFloat(s) || 0);
          const x = document.querySelector(".sidebar-fechar");
          const sair = [...document.querySelectorAll(".sidebar-bottom .text-btn")].pop();
          const perfil = document.querySelector(".user-profile");
          const op = document.querySelector(".workspace.operation-picker");
          const meio = (el) => (el ? Math.round(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2) : -1);
          return {
            xEscondido: !x || !x.offsetWidth,
            sairSoIcone: !!sair && px(getComputedStyle(sair).fontSize) === 0 && !!sair.querySelector("svg"),
            sairCabe: !!sair && sair.scrollWidth <= sair.clientWidth + 1,
            seletorVisivel: !!op && op.offsetWidth > 0,
            seletorClicavel: !!op && !!op.querySelector("select"),
            eixo: [meio(document.querySelector(".logo-mark")), meio(document.querySelector(".nav-item.active")), meio(perfil), meio(sair)],
            indicador: (() => {
              const a = document.querySelector(".nav-item.active");
              if (!a) return null;
              const b = getComputedStyle(a, "::before");
              return {esquerda: px(b.left), largura: px(b.width), dentro: px(b.left) >= 0 && px(b.left) + px(b.width) <= a.clientWidth};
            })(),
          };
        });
        anota(trilho.xEscondido, "o X de fechar não existe no PC");
        anota(trilho.sairSoIcone, "no trilho o Sair é só o ícone");
        anota(trilho.sairCabe, "e nada nele fica cortado");
        anota(trilho.seletorVisivel && trilho.seletorClicavel, "o seletor de operação virou ícone clicável");
        const eixos = trilho.eixo.filter((v) => v > 0);
        anota(Math.max(...eixos) - Math.min(...eixos) <= 2, `tudo no mesmo eixo (${trilho.eixo.join(", ")})`);
        anota(!!trilho.indicador?.dentro, `o indicador do item ativo fica dentro do trilho (${JSON.stringify(trilho.indicador)})`);

        /* A troca do logo pela seta: um de cada vez, nunca os dois. */
        const antesDoHover = await p.evaluate(() => [getComputedStyle(document.querySelector(".logo-mark")).opacity, getComputedStyle(document.querySelector(".sidebar-collapse")).opacity]);
        await p.locator(".sidebar-collapse").hover();
        await dormir(400);
        const comHover = await p.evaluate(() => [getComputedStyle(document.querySelector(".logo-mark")).opacity, getComputedStyle(document.querySelector(".sidebar-collapse")).opacity]);
        anota(+antesDoHover[0] === 1 && +antesDoHover[1] === 0, `parado, aparece só o logo (${antesDoHover.join(" / ")})`);
        anota(+comHover[0] === 0 && +comHover[1] === 1, `no hover, aparece só a seta (${comHover.join(" / ")})`);
        await p.screenshot({ path: join(PASTA, `${t.nome}-trilho-logo-hover.png`) });
        await p.locator(".sidebar-collapse").click();
        await dormir(600);
      } else {
        await p.locator(".topbar .mobile-menu").click();
        await dormir(700);
        const gaveta = await p.evaluate(() => {
          const s = document.querySelector(".sidebar");
          const e = getComputedStyle(s);
          const fundo = document.querySelector(".sidebar-backdrop");
          const corpo = document.querySelector(".app");
          return {
            aberta: s.getBoundingClientRect().left >= -1 && getComputedStyle(s).visibility !== "hidden",
            opaca: !/rgba\([^)]*,\s*0?\.\d+\)/.test(e.backgroundColor) && e.backdropFilter === "none",
            fundoEscuro: !!fundo && fundo.offsetWidth > 0,
            travou: getComputedStyle(corpo).overflow === "hidden",
            transicao: e.transitionDuration,
          };
        });
        anota(gaveta.aberta, "a gaveta abriu");
        anota(gaveta.opaca, `a gaveta é opaca (sem transparência nem blur)`);
        anota(gaveta.fundoEscuro, "o fundo escurece atrás dela");
        anota(gaveta.travou, "a rolagem de trás fica travada");
        anota(parseFloat(gaveta.transicao) > 0, `com transição (${gaveta.transicao})`);
        await p.screenshot({ path: join(PASTA, `${t.nome}-gaveta.png`) });

        // Fecha pelo X.
        await p.locator(".sidebar-fechar").click();
        await dormir(700);
        /* A barra flutua com 14px de folga, então fechada ela ainda "termina" em
           14px: o que diz se está aberta é a visibilidade e o translate. */
        const fechou = await p.evaluate(() => {
          const s = document.querySelector(".sidebar");
          return getComputedStyle(s).visibility === "hidden" || s.getBoundingClientRect().left < -10;
        });
        anota(fechou, "o X fecha a gaveta");

        // E pelo Esc.
        await p.locator(".topbar .mobile-menu").click();
        await dormir(600);
        await p.keyboard.press("Escape");
        await dormir(600);
        anota(await p.evaluate(() => {
          const s = document.querySelector(".sidebar");
          return getComputedStyle(s).visibility === "hidden" || s.getBoundingClientRect().left < -10;
        }), "o Esc fecha a gaveta");
      }
    } catch (e) {
      anota(false, `${t.nome}: ERRO ${e.message.slice(0, 140)}`);
      await p.screenshot({ path: join(PASTA, `${t.nome}-erro.png`) }).catch(() => null);
    }
    await ctx.close();
    await browser.close();
    if (t.video) {
      const videos = readdirSync(PASTA).filter((f) => f.endsWith(".webm") && !f.startsWith("menu-"));
      const ultimo = videos.sort().pop();
      if (ultimo) renameSync(join(PASTA, ultimo), join(PASTA, `menu-${t.nome}.webm`));
    }
  }
}, { local: LOCAL });

console.log("");
if (!falhas.length) console.log(`menu certo nas quatro larguras. Prints e vídeos em ${PASTA}`);
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
