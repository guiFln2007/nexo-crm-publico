// Print antes/depois da paleta, da área segura do iPhone e do ícone.
//
//   node scripts/prints-paleta.mjs --rodada=antes
//   node scripts/prints-paleta.mjs --rodada=depois
//
// Três coisas por rodada, no iPhone emulado como APP INSTALADO (standalone):
//
//   1. Visão geral e Agenda, para comparar a cor lado a lado;
//   2. as mesmas duas com a ÁREA SEGURA SIMULADA — uma faixa vermelha
//      translúcida desenhada sobre a altura da Dynamic Island de cada aparelho,
//      com o inset injetado por CSS. O motor headless não tem recorte de tela e
//      não expõe `env(safe-area-inset-*)`: injetar o valor nas mesmas
//      propriedades que o `area-segura.css` corrige é o que dá para provar aqui,
//      e a faixa mostra na hora se o cabeçalho ficou por baixo dela;
//   3. o ícone do app em 16, 32 e 180, desenhado num canvas a partir dos
//      arquivos no ar — "o arquivo existe" não responde "dá para reconhecer".
//
// O iPhone SE entra de propósito, com inset 0: é ele que mostra se a correção
// reservou espaço vazio em aparelho sem ilha.
import { webkit, devices } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const RODADA = arg("rodada", "antes");
const PASTA = join("auditoria-celular", `paleta-${RODADA}`);
mkdirSync(PASTA, { recursive: true });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/* Os insets de topo de cada aparelho, em pontos CSS. iPhone 14 Pro e 15 Pro Max
   têm 59; o 16 tem 62; o SE não tem recorte nenhum. */
const APARELHOS = [
  { nome: "iphone-14-pro", largura: 393, altura: 852, insetTopo: 59, insetBase: 34 },
  { nome: "iphone-15-pro-max", largura: 430, altura: 932, insetTopo: 59, insetBase: 34 },
  { nome: "iphone-16", largura: 393, altura: 852, insetTopo: 62, insetBase: 34 },
  { nome: "iphone-se", largura: 375, altura: 667, insetTopo: 0, insetBase: 0 },
];

/* O inset injetado nas MESMAS propriedades que o `area-segura.css` ajusta, mais
   a faixa que marca a área da ilha. É o espelho daquele arquivo: se ele mudar,
   isto muda junto — e é por isso que a faixa fica no print, para o olho
   conferir em vez de acreditar. */
const simular = (topo, base) => `
  .topbar, .overview-layout .topbar {
    height: auto !important;
    min-height: calc(56px + ${topo}px) !important;
    padding-top: ${topo}px !important;
  }
  .sidebar, .compact-nav .sidebar { padding-top: ${topo}px !important; }
  .sidebar-fechar { top: calc(14px + ${topo}px) !important; }
  /* O pé da gaveta já descontava a barra de gestos em celular-telas.css;
     sem repetir isso aqui o print mostrava o "Sair" por baixo da faixa e
     acusava um defeito que não existe. */
  .sidebar .sidebar-bottom { padding-bottom: calc(14px + ${base}px) !important; }
  .fab { bottom: calc(18px + ${base}px) !important; }
  .toast { bottom: calc(26px + ${base}px) !important; }
  .ativacao {
    padding-top: calc(24px + ${topo}px) !important;
    padding-bottom: calc(24px + ${base}px) !important;
  }
  .marca-ilha {
    position: fixed; left: 0; right: 0; top: 0; height: ${topo}px;
    background: rgba(230, 40, 70, .34); border-bottom: 1px solid rgba(230,40,70,.8);
    z-index: 99999; pointer-events: none;
  }
  .marca-gestos {
    position: fixed; left: 0; right: 0; bottom: 0; height: ${base}px;
    background: rgba(230, 40, 70, .22); border-top: 1px solid rgba(230,40,70,.7);
    z-index: 99999; pointer-events: none;
  }
`;

await comContasDeAuditoria(async (vars) => {
  for (const ap of APARELHOS) {
    const browser = await webkit.launch();
    const ctx = await browser.newContext({
      ...devices["iPhone 13"],
      viewport: { width: ap.largura, height: ap.altura },
      ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    });
    /* `standalone` é o que o iPhone reporta no app instalado, e é o que faz o
       CRM esconder o convite de instalar. */
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { get: () => true });
      try { localStorage.setItem("nexo-ativacao-vista", "print"); } catch { /* ok */ }
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    console.log(`\n${ap.nome} (${ap.largura}x${ap.altura}, inset de topo ${ap.insetTopo}px)`);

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

      const abrir = async (hash, rotulo) => {
        await p.evaluate((h) => { window.location.hash = h; }, hash);
        await dormir(2200);
        await p.screenshot({ path: join(PASTA, `${ap.nome}-${rotulo}.png`) });
      };

      // 1. As duas telas, do jeito que estão.
      await abrir("dashboard", "visao-geral");
      await abrir("agenda", "agenda");

      /* 2. Com a área do recorte MARCADA — e o inset injetado só na rodada
         "depois". É isso que faz o par de prints valer: na rodada "antes" o
         CSS que está no ar não tem `env()` nenhum, o emulador reporta inset 0 e
         o cabeçalho sobe por baixo da faixa, que é o defeito; na rodada
         "depois" a injeção é o espelho do `area-segura.css` com inset real,
         porque motor headless não tem recorte de tela e nunca devolve
         `env(safe-area-inset-top)` diferente de zero. */
      if (RODADA === "depois") await p.addStyleTag({ content: simular(ap.insetTopo, ap.insetBase) });
      await p.evaluate(() => {
        for (const c of ["marca-ilha", "marca-gestos"]) {
          const d = document.createElement("div"); d.className = c; document.body.appendChild(d);
        }
      });
      await abrir("dashboard", "visao-geral-area-segura");
      // A gaveta aberta é onde a marca "nexo crm" ficava atrás do relógio.
      await p.locator(".topbar .mobile-menu").tap();
      await dormir(700);
      await p.screenshot({ path: join(PASTA, `${ap.nome}-gaveta-area-segura.png`) });

      /* A medida que vale: o primeiro conteúdo do cabeçalho começa DEPOIS da
         faixa da ilha? */
      const medida = await p.evaluate(() => {
        const b = document.querySelector(".topbar .mobile-menu") || document.querySelector(".topbar .breadcrumbs");
        const marca = document.querySelector(".sidebar .brand");
        return {
          topoDoBotao: b ? Math.round(b.getBoundingClientRect().top) : -1,
          topoDaMarca: marca ? Math.round(marca.getBoundingClientRect().top) : -1,
        };
      });
      /* Na rodada "antes" o esperado é FALHAR: é o print do problema. */
      const okTop = medida.topoDoBotao >= ap.insetTopo;
      const okMarca = medida.topoDaMarca >= ap.insetTopo;
      console.log(`  ${okTop ? "ok    " : "FALHOU"} o hambúrguer começa em ${medida.topoDoBotao}px (ilha até ${ap.insetTopo}px)`);
      console.log(`  ${okMarca ? "ok    " : "FALHOU"} a marca da gaveta começa em ${medida.topoDaMarca}px`);
      await p.keyboard.press("Escape");
      await dormir(400);

      // 3. O ícone, desenhado nos tamanhos em que a pessoa o vê.
      if (ap.nome === "iphone-14-pro") {
        const icone = await ctx.newPage();
        await icone.setViewportSize({ width: 460, height: 300 });
        /* Página PRÓPRIA, e não o CRM com o body reescrito: o React volta a
           renderizar por cima e o print sai com a tela do CRM. */
        const v = Date.now();
        await icone.setContent(`
          <body style="margin:0;padding:28px;display:flex;gap:30px;align-items:flex-end;
                       background:#f5f6fa;font:12px system-ui;color:#22293b">
            <figure style="margin:0;display:flex;flex-direction:column;gap:10px;align-items:center">
              <img src="${BASE}/favicon.ico?p=${v}" width="16" height="16" style="border-radius:4px">
              <figcaption>16px</figcaption></figure>
            <figure style="margin:0;display:flex;flex-direction:column;gap:10px;align-items:center">
              <img src="${BASE}/favicon.ico?p=${v}" width="32" height="32" style="border-radius:7px">
              <figcaption>32px</figcaption></figure>
            <figure style="margin:0;display:flex;flex-direction:column;gap:10px;align-items:center">
              <img src="${BASE}/apple-touch-icon.png?p=${v}" width="180" height="180" style="border-radius:40px">
              <figcaption>180px · tela de início</figcaption></figure>
          </body>`, { waitUntil: "networkidle" });
        await dormir(1200);
        await icone.screenshot({ path: join(PASTA, "icone-16-32-180.png") });
        await icone.close();
      }
    } catch (e) {
      console.log(`  FALHOU ${e.message}`);
      await p.screenshot({ path: join(PASTA, `${ap.nome}-erro.png`) }).catch(() => {});
    } finally {
      await ctx.close();
      await browser.close();
    }
  }
});

console.log(`\nPrints em ${PASTA}/`);
