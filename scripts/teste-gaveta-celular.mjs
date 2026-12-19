// A gaveta do menu no celular, e a tela de ativação do primeiro acesso.
//
// Existe por causa de 01/12: com a gaveta aberta, arrastar para baixo movia O
// APP TODO e a lista do menu não rolava — não havia como chegar em Follow-ups
// e nos itens de baixo. Três causas somadas:
//
//   1. `.sidebar` em `position:fixed; inset:0` ancora na janela de LAYOUT do
//      iOS, que não encolhe com a barra de endereço à mostra: o pé da gaveta
//      ficava fora da tela.
//   2. `.nav-scroll` herdava `min-height:200px` do desktop, então o flex não
//      podia encolhê-la numa tela baixa e o conteúdo era empurrado para fora.
//   3. sem `overscroll-behavior: contain`, a rolagem encadeava no documento —
//      e `overflow:hidden` no `.app` não segura o body no WebKit.
//
// A medida que importa é a ALTURA BAIXA: 390x664 é o iPhone 13 com a barra de
// endereço do Safari à mostra, que é como a equipe usa. Em 390x844 (tela
// cheia) o menu caberia inteiro e nada disso apareceria.
//
//   node scripts/teste-gaveta-celular.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium, devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const PASTA = join("auditoria-celular", "gaveta");
mkdirSync(PASTA, { recursive: true });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const anota = (ok, texto) => { console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto); };

await comContasDeAuditoria(async (vars) => {
  const TELAS = [
    {
      nome: "iPhone 390x664 (WebKit, barra de endereço à mostra)",
      motor: webkit,
      perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 664 } },
    },
    {
      nome: "Android 412x915 (Chromium, toque)",
      motor: chromium,
      perfil: { ...devices["Pixel 5"], viewport: { width: 412, height: 915 } },
    },
  ];

  for (const t of TELAS) {
    const browser = await t.motor.launch();
    const ctx = await browser.newContext({
      ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      recordVideo: { dir: PASTA, size: t.perfil.viewport },
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    console.log(`\n${t.nome}`);
    const erros = [];
    p.on("console", (m) => { if (m.type() === "error") erros.push(m.text()); });
    /* Qual requisição falhou, e não só "deu 401": sem a URL o erro de console
       não responde nada. */
    p.on("response", (r) => { if (r.status() >= 400) erros.push(`${r.status()} ${new URL(r.url()).pathname}`); });

    try {
      await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
      if (!(await p.locator(".app").count())) {
        const c = p.locator(".boot input");
        await c.nth(0).fill(vars.AUDIT_SDR_EMAIL);
        await c.nth(1).fill(vars.AUDIT_SDR_SENHA);
        await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
        await p.waitForSelector(".app", { timeout: 45_000 });
      }
      await dormir(2500);

      /* ---- 4. A TELA DE ATIVAÇÃO ------------------------------------------
         Primeiro acesso pelo celular: o localStorage está limpo, então ela tem
         de estar na frente, com UM botão grande. */
      /* O estado do push decide se a tela TEM de aparecer. Navegador emulado
         costuma vir com a notificação já negada (`denied`), e aí não há o que
         ativar — a tela não aparecer ali é o certo, não uma falha. */
      const permissao = await p.evaluate(() => (typeof Notification === "undefined" ? "sem-api" : Notification.permission));
      const ativacao = await p.evaluate(() => {
        const el = document.querySelector(".ativacao");
        if (!el) return null;
        const botao = el.querySelector(".ativacao-botao");
        const r = botao?.getBoundingClientRect();
        return {
          titulo: el.querySelector("h2")?.textContent ?? "",
          botao: botao?.textContent?.trim() ?? "",
          alturaDoBotao: r ? Math.round(r.height) : 0,
          larguraDoBotao: r ? Math.round(r.width) : 0,
          cobreATela: el.getBoundingClientRect().height >= innerHeight - 2,
        };
      });
      const deviaAparecer = permissao === "default" || permissao === "granted" || permissao === "sem-api";
      if (deviaAparecer) anota(!!ativacao, `a tela de ativação aparece no primeiro acesso${ativacao ? ` — "${ativacao.titulo}"` : ""}`);
      else console.log(`  (pulado) notificação já está "${permissao}" neste navegador: não há o que ativar`);
      if (ativacao) {
        anota(ativacao.cobreATela, "ela ocupa a tela inteira");
        anota(ativacao.alturaDoBotao >= 44, `o botão "${ativacao.botao}" tem alvo de dedo — ${ativacao.alturaDoBotao}px de altura`);
        await p.screenshot({ path: join(PASTA, `ativacao-${t.perfil.viewport.width}.png`) });
        /* Fecha e não volta: o resto do teste é sobre a gaveta. O botão muda
           com o caso — no iPhone fora do app instalado não há "Ativar", então
           a tela só ensina a instalar e se despede com "Entendi". */
        const depois = p.locator(".ativacao-depois");
        const fechar = (await depois.count()) ? depois : p.locator(".ativacao-botao");
        const rotulo = (await fechar.textContent())?.trim();
        await fechar.tap();
        await dormir(400);
        anota(!(await p.locator(".ativacao").count()), `"${rotulo}" fecha a tela de ativação`);
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector(".app", { timeout: 45_000 });
        await dormir(2000);
        anota(!(await p.locator(".ativacao").count()), "e ela não volta no carregamento seguinte");
      }

      /* ---- 3. A GAVETA ----------------------------------------------------- */
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.locator(".topbar .mobile-menu").tap();
      await dormir(600);
      anota(await p.locator(".sidebar.expanded").count() > 0, "o hambúrguer abre a gaveta");

      const estilo = await p.evaluate(() => {
        const s = getComputedStyle(document.querySelector(".sidebar"));
        const n = getComputedStyle(document.querySelector(".sidebar .nav-scroll"));
        const b = getComputedStyle(document.body);
        return {
          altura: Math.round(parseFloat(s.height)), janela: innerHeight,
          gavetaOverscroll: s.overscrollBehaviorY, navOverflow: n.overflowY,
          navOverscroll: n.overscrollBehaviorY, navMin: n.minHeight,
          bodyPosicao: b.position,
        };
      });
      anota(Math.abs(estilo.altura - estilo.janela) <= 2,
        `a gaveta tem a altura da janela de verdade — ${estilo.altura}px em ${estilo.janela}px`);
      anota(estilo.navOverflow === "auto" || estilo.navOverflow === "scroll",
        `a lista do menu rola sozinha (overflow-y: ${estilo.navOverflow})`);
      anota(estilo.navOverscroll === "contain" && estilo.gavetaOverscroll === "contain",
        `a rolagem não encadeia no app (overscroll-behavior: ${estilo.navOverscroll} na lista, ${estilo.gavetaOverscroll} na gaveta)`);
      anota(estilo.navMin === "0px", `a lista pode encolher numa tela baixa (min-height: ${estilo.navMin})`);
      anota(estilo.bodyPosicao === "fixed", `o fundo está travado de verdade (body position: ${estilo.bodyPosicao})`);

      /* O TESTE QUE RESPONDE A RECLAMAÇÃO: chegar no último item.
         Rola a lista até o fim e pergunta se o último item do menu está dentro
         da tela E se é ele que o dedo encontra naquele ponto — rect dentro da
         janela não basta, porque elemento coberto por outro não é tocável. */
      const ultimo = await p.evaluate(async () => {
        const nav = document.querySelector(".sidebar .nav-scroll");
        const itens = [...nav.querySelectorAll(".nav-item")];
        const alvo = itens[itens.length - 1];
        const nome = alvo?.textContent?.trim() ?? "";
        const rolavel = nav.scrollHeight > nav.clientHeight + 1;
        nav.scrollTop = nav.scrollHeight;
        await new Promise((r) => setTimeout(r, 400));
        const r = alvo.getBoundingClientRect();
        const meio = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          nome, rolavel, quantos: itens.length,
          rolou: nav.scrollTop > 0,
          dentro: r.top >= 0 && r.bottom <= innerHeight + 1,
          tocavel: !!meio && (meio === alvo || alvo.contains(meio)),
          topo: Math.round(r.top), base: Math.round(r.bottom), janela: innerHeight,
        };
      });
      anota(ultimo.dentro && ultimo.tocavel,
        `o último item do menu ("${ultimo.nome}", ${ultimo.quantos}º) é alcançável — ${ultimo.topo}–${ultimo.base}px numa janela de ${ultimo.janela}px${ultimo.rolavel ? `, depois de rolar` : ", sem precisar rolar"}`);

      /* Follow-ups pelo nome, que é o item que ele citou. */
      const followup = await p.evaluate(async () => {
        const nav = document.querySelector(".sidebar .nav-scroll");
        const alvo = [...nav.querySelectorAll(".nav-item")].find((b) => /follow/i.test(b.textContent || ""));
        if (!alvo) return {achou: false};
        alvo.scrollIntoView({block: "center"});
        await new Promise((r) => setTimeout(r, 400));
        const r = alvo.getBoundingClientRect();
        const meio = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {achou: true, nome: alvo.textContent.trim(), dentro: r.top >= 0 && r.bottom <= innerHeight + 1,
          tocavel: !!meio && (meio === alvo || alvo.contains(meio))};
      });
      anota(!followup.achou || (followup.dentro && followup.tocavel),
        followup.achou ? `"${followup.nome}" alcançável` : "Follow-ups não está no menu deste papel (SDR)");

      /* ROLAR DENTRO DA GAVETA NÃO MOVE O APP.
         `mouse.wheel` é entregue como rolagem de verdade nos dois motores, e é
         o que o `overscroll-behavior` precisa atravessar. Rola para baixo bem
         além do fim da lista: é no fim que o encadeamento acontecia. */
      const antes = await p.evaluate(() => ({janela: window.scrollY, nav: document.querySelector(".sidebar .nav-scroll").scrollTop}));
      await p.mouse.move(t.perfil.viewport.width / 4, t.perfil.viewport.height / 2);
      for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 400); await dormir(120); }
      await dormir(500);
      const depois = await p.evaluate(() => ({janela: window.scrollY, nav: document.querySelector(".sidebar .nav-scroll").scrollTop}));
      anota(depois.janela === antes.janela,
        `rolar na gaveta não mexe o app — janela em ${antes.janela} antes e ${depois.janela} depois`);
      anota(depois.nav >= antes.nav, `e a lista do menu é quem rola — scrollTop ${antes.nav} → ${depois.nav}`);
      await p.screenshot({ path: join(PASTA, `gaveta-rolada-${t.perfil.viewport.width}.png`) });

      /* Fechar devolve a rolagem onde estava: a trava do body não pode custar
         o lugar da pessoa na tela. */
      await p.keyboard.press("Escape");
      await dormir(600);
      const solto = await p.evaluate(() => ({posicao: getComputedStyle(document.body).position, topo: document.body.style.top}));
      anota(solto.posicao !== "fixed" && !solto.topo, `fechar destrava o fundo (position: ${solto.posicao})`);

      anota(!erros.length, erros.length ? `console: ${erros.slice(0, 2).join(" | ")}` : "console sem erro");
    } catch (e) {
      anota(false, `quebrou: ${e.message}`);
      await p.screenshot({ path: join(PASTA, `erro-${t.perfil.viewport.width}.png`) }).catch(() => {});
    } finally {
      await ctx.close();
      await browser.close();
    }
  }
});

console.log(falhas.length ? `\n${falhas.length} falha(s):\n - ${falhas.join("\n - ")}` : `\nTudo ok. Prints e vídeo em ${PASTA}/`);
process.exit(falhas.length ? 1 : 0);
