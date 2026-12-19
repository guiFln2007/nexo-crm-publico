// Pente fino da área segura e do redimensionamento, tela por tela.
//
//   node scripts/auditoria-area-segura.mjs --rodada=antes
//   node scripts/auditoria-area-segura.mjs --rodada=depois --so=iphone-14
//
// Sete perfis, três papéis, e em cada tela a mesma pergunta: alguma coisa
// ficou POR BAIXO do recorte, cortada, com rolagem lateral ou com espaço vazio
// que não devia existir?
//
// O motor headless não tem recorte de tela e devolve `env(safe-area-inset-*)`
// igual a zero, sempre. Por isso `app/area-segura.css` guarda os quatro
// valores em VARIÁVEIS: aqui elas são injetadas no `:root` com os números de
// cada aparelho, e o CSS inteiro responde — um lugar só, em vez de repetir
// cada regra dentro do teste e arriscar testar o espelho em vez do original.
//
// As faixas vermelhas marcam onde o sistema desenha por cima. O que estiver
// debaixo delas está errado.
import { chromium, devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const RODADA = arg("rodada", "depois");
const SO = arg("so", "");
const QUEM = arg("quem", "");
const PASTA = join("auditoria-celular", `area-segura-${RODADA}`);
mkdirSync(PASTA, { recursive: true });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const APARELHOS = [
  { nome: "iphone-14", motor: webkit, perfil: devices["iPhone 13"], l: 390, a: 844, topo: 47, base: 34, celular: true },
  { nome: "iphone-14-pro", motor: webkit, perfil: devices["iPhone 13"], l: 393, a: 852, topo: 59, base: 34, celular: true },
  { nome: "iphone-15-pro-max", motor: webkit, perfil: devices["iPhone 13"], l: 430, a: 932, topo: 59, base: 34, celular: true },
  { nome: "iphone-se", motor: webkit, perfil: devices["iPhone 13"], l: 375, a: 667, topo: 0, base: 0, celular: true },
  { nome: "android", motor: chromium, perfil: devices["Pixel 5"], l: 412, a: 915, topo: 24, base: 16, celular: true },
  { nome: "desktop-1440", motor: chromium, perfil: {}, l: 1440, a: 900, topo: 0, base: 0, celular: false },
  { nome: "desktop-1920", motor: chromium, perfil: {}, l: 1920, a: 947, topo: 0, base: 0, celular: false },
].filter((x) => !SO || x.nome.includes(SO));

const TELAS = [
  { id: "dashboard", rotulo: "Visão geral" },
  { id: "pipeline", rotulo: "Pipeline de vendas" },
  { id: "leads", rotulo: "Leads" },
  { id: "agenda", rotulo: "Agenda" },
  { id: "tasks", rotulo: "Tarefas" },
  { id: "finance", rotulo: "Financeiro" },
  { id: "team", rotulo: "Equipe" },
  { id: "appearance", rotulo: "Aparência e sons" },
];

const PAPEIS = (QUEM ? [QUEM] : ["dono", "sdr", "closer"]).map((q) => ({
  quem: q, chave: { dono: "AUDIT_DONO", sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER" }[q],
}));

const achados = [];
const anota = (ok, onde, texto) => {
  if (!ok) achados.push(`${onde}: ${texto}`);
  return ok;
};

/* Injetado no `:root`: as MESMAS variáveis que o CSS lê. Mais as faixas, que
   são só marcação visual para o print. */
/* A rodada "antes" reproduz as REGRAS DA VERSÃO ANTERIOR com os números do
   aparelho. É preciso porque o CSS que está no ar usa `env()` literal, e o
   motor headless devolve 0 para `env()` sempre — sem isto o print do "antes"
   mostraria uma tela sem inset nenhum, que não é o que o Gui está vendo.
   Só as regras que mudaram entram aqui; é o retrato do defeito, não do CSS. */
const simularAntigo = (topo, base, celular) => `
  .topbar, .overview-layout .topbar {
    height: auto !important;
    min-height: calc(${celular ? 56 : 66}px + ${topo}px) !important;
    padding-top: ${topo}px !important;
    padding-left: 12px !important;
    padding-right: 12px !important;
  }
  .main { padding-left: 16px !important; padding-right: 16px !important; }
  .sidebar, .compact-nav .sidebar { padding-top: ${topo}px !important; }
  .sidebar-fechar { top: calc(14px + ${topo}px) !important; }
  .modal-overlay, .drawer-overlay { padding-top: max(25px, ${topo}px) !important; }
  .folha { max-height: calc(86dvh - ${topo}px) !important; }
  .modal { max-height: calc(100dvh - 50px - ${topo}px) !important; }
  .fab { bottom: calc(18px + ${base}px) !important; }
  .toast { bottom: calc(26px + ${base}px) !important; }
  .sidebar-bottom { padding-bottom: calc(14px + ${base}px) !important; }
  .marca-ilha { position: fixed; left: 0; right: 0; top: 0; height: ${topo}px;
    background: rgba(230,40,70,.30); border-bottom: 1px solid rgba(230,40,70,.85);
    z-index: 99999; pointer-events: none; }
  .marca-gestos { position: fixed; left: 0; right: 0; bottom: 0; height: ${base}px;
    background: rgba(230,40,70,.20); border-top: 1px solid rgba(230,40,70,.7);
    z-index: 99999; pointer-events: none; }
`;

const simular = (topo, base) => `
  :root {
    --inset-topo: ${topo}px !important;
    --inset-base: ${base}px !important;
    --inset-esq: 0px !important;
    --inset-dir: 0px !important;
  }
  .marca-ilha { position: fixed; left: 0; right: 0; top: 0; height: ${topo}px;
    background: rgba(230,40,70,.30); border-bottom: 1px solid rgba(230,40,70,.85);
    z-index: 99999; pointer-events: none; }
  .marca-gestos { position: fixed; left: 0; right: 0; bottom: 0; height: ${base}px;
    background: rgba(230,40,70,.20); border-top: 1px solid rgba(230,40,70,.7);
    z-index: 99999; pointer-events: none; }
`;

/* A medição. Tudo o que responde "está quebrado?" numa chamada só. */
const medir = ({ topo, base }) => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const doc = document.documentElement;
  const out = {
    rolagemLateral: doc.scrollWidth - doc.clientWidth,
    janela: { l: innerWidth, a: innerHeight },
    sobIlha: [],
    sobGestos: [],
    cortados: [],
  };

  // Quem encosta no alto: o cabeçalho e o que é fixo lá em cima.
  for (const sel of [".topbar .mobile-menu", ".topbar .breadcrumbs", ".topbar .overview-title",
                     ".sidebar .brand", ".ativacao h2", ".modal-header", ".drawer-top"]) {
    const el = document.querySelector(sel);
    if (!el || !vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top < topo - 0.5) out.sobIlha.push({ sel, topo: Math.round(r.top) });
  }

  /* Quem encosta embaixo. A CAIXA de uma folha colada na borda encosta mesmo
     — é o desenho dela. Quem não pode entrar na faixa de gestos é o que a
     pessoa TOCA, então a medida é do botão de dentro, e não do contêiner. */
  const peDeBaixo = [
    { sel: ".fab", alvo: ".fab" },
    { sel: ".toast", alvo: ".toast" },
    { sel: ".folha-pe", alvo: ".folha-pe .btn" },
    { sel: ".sidebar-bottom .text-btn", alvo: ".sidebar-bottom .text-btn" },
    { sel: ".m-rodape", alvo: ".m-rodape .btn, .m-rodape button" },
  ];
  for (const { sel, alvo } of peDeBaixo) {
    if (!document.querySelector(sel)) continue;
    const el = document.querySelector(alvo) || document.querySelector(sel);
    if (!el || !vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > innerHeight - base + 0.5) out.sobGestos.push({ sel, base: Math.round(innerHeight - r.bottom) });
  }

  // Conteúdo cortado na direita (o clássico do redimensionamento).
  for (const el of document.querySelectorAll(".main, .panel, .metric, .topbar, .page-heading")) {
    const r = el.getBoundingClientRect();
    if (r.right > innerWidth + 1) out.cortados.push({ sel: el.className.split(" ")[0], sobra: Math.round(r.right - innerWidth) });
  }

  /* O CABEÇALHO E O CONTEÚDO COMEÇAM NA MESMA COLUNA?
     É o que o olho pega primeiro quando "o redimensionamento quebrou": o
     título do topo numa margem e os cards noutra. Mede-se o espaçamento
     INTERNO de cada um, porque os dois ocupam a largura toda. */
  const tb = document.querySelector(".topbar");
  const main = document.querySelector(".main");
  if (tb && main) {
    const et = getComputedStyle(tb), em = getComputedStyle(main);
    out.alinhamento = {
      topbarEsq: Math.round(parseFloat(et.paddingLeft)),
      mainEsq: Math.round(parseFloat(em.paddingLeft)),
      topbarDir: Math.round(parseFloat(et.paddingRight)),
      mainDir: Math.round(parseFloat(em.paddingRight)),
      alturaTopbar: Math.round(tb.getBoundingClientRect().height),
    };
  }
  // Espaço vazio: o cabeçalho não pode ser mais alto que o necessário.
  return out;
};

await comContasDeAuditoria(async (vars) => {
  for (const ap of APARELHOS) {
    for (const papel of PAPEIS) {
      if (!ap.celular && papel.quem !== "dono") continue; // desktop: um papel basta
      const browser = await ap.motor.launch();
      const ctx = await browser.newContext({
        ...ap.perfil, viewport: { width: ap.l, height: ap.a },
        ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      });
      if (ap.celular) {
        await ctx.addInitScript(() => {
          Object.defineProperty(navigator, "standalone", { get: () => true });
          try { localStorage.setItem("nexo-ativacao-vista", "auditoria"); } catch { /* ok */ }
        });
      }
      const p = await ctx.newPage();
      p.setDefaultTimeout(30_000);
      const onde0 = `${ap.nome}/${papel.quem}`;
      console.log(`\n${onde0} (${ap.l}x${ap.a}, inset ${ap.topo}/${ap.base})`);

      try {
        await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
        if (!(await p.locator(".app").count())) {
          const c = p.locator(".boot input");
          await c.nth(0).fill(vars[papel.chave + "_EMAIL"]);
          await c.nth(1).fill(vars[papel.chave + "_SENHA"]);
          await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
          await p.waitForSelector(".app", { timeout: 45_000 });
        }
        await dormir(2200);

        /* A altura do cabeçalho ANTES de injetar o recorte, por papel: é contra
           ela que se mede o crescimento. Sem esta referência o teste teria de
           saber o número que cada arquivo de CSS declara, e erraria sempre que
           um deles mudasse. */
        const alturaBase = {};
        alturaBase[papel.quem] = await p.evaluate(() => {
          const tb = document.querySelector(".topbar");
          return tb ? Math.round(tb.getBoundingClientRect().height) : undefined;
        });

        if (ap.topo || ap.base) {
          await p.addStyleTag({ content: RODADA === "antes"
            ? simularAntigo(ap.topo, ap.base, ap.l <= 900)
            : simular(ap.topo, ap.base) });
          await p.evaluate(() => {
            for (const c of ["marca-ilha", "marca-gestos"]) {
              if (document.querySelector("." + c)) continue;
              const d = document.createElement("div"); d.className = c; document.body.appendChild(d);
            }
          });
          await dormir(400);
        }

        for (const t of TELAS) {
          await p.evaluate((h) => { window.location.hash = h; }, t.id);
          await dormir(1500);
          const onde = `${onde0}/${t.id}`;
          const m = await p.evaluate(medir, { topo: ap.topo, base: ap.base });
          anota(!m.sobIlha.length, onde, `POR BAIXO DA ILHA: ${m.sobIlha.map((x) => `${x.sel} em ${x.topo}px`).join(", ")}`);
          anota(!m.sobGestos.length, onde, `sob a barra de gestos: ${m.sobGestos.map((x) => `${x.sel} a ${x.base}px`).join(", ")}`);
          anota(m.rolagemLateral <= 1, onde, `rolagem lateral de ${m.rolagemLateral}px`);
          anota(!m.cortados.length, onde, `cortado na direita: ${m.cortados.map((x) => `${x.sel} +${x.sobra}px`).join(", ")}`);
          /* A ALTURA DO CABEÇALHO é a medida que vale aqui: ela tem de crescer
             EXATAMENTE o tamanho do recorte, nem mais nem menos. Mais é espaço
             vazio; menos é conteúdo por baixo da ilha.

             O que NÃO se mede: comparar o `padding` do `.topbar` com o do
             `.main`. No celular o cabeçalho tem 12px e o conteúdo 0 desde
             sempre — o gutter da tela vem do `.shell`, e no desktop o
             `orbital.css` dá outros valores ainda. Comparar os dois acusava
             defeito em todas as telas de todos os aparelhos, inclusive nas
             que nunca foram tocadas. */
          if (m.alinhamento && alturaBase[papel.quem] !== undefined) {
            const cresceu = m.alinhamento.alturaTopbar - alturaBase[papel.quem];
            anota(Math.abs(cresceu - ap.topo) <= 2, onde,
              `o cabeçalho cresceu ${cresceu}px para um recorte de ${ap.topo}px`);
          }
          await p.screenshot({ path: join(PASTA, `${ap.nome}-${papel.quem}-${t.id}.png`) });
        }

        // Os modais e menus, na tela onde cada um vive.
        if (ap.celular) {
          await p.evaluate(() => { window.location.hash = "dashboard"; });
          await dormir(1200);
          await p.locator(".topbar .mobile-menu").tap();
          await dormir(700);
          const g = await p.evaluate(medir, { topo: ap.topo, base: ap.base });
          anota(!g.sobIlha.length, `${onde0}/gaveta`, `POR BAIXO DA ILHA: ${g.sobIlha.map((x) => `${x.sel} em ${x.topo}px`).join(", ")}`);
          anota(!g.sobGestos.length, `${onde0}/gaveta`, `sob a barra de gestos: ${g.sobGestos.map((x) => `${x.sel} a ${x.base}px`).join(", ")}`);
          await p.screenshot({ path: join(PASTA, `${ap.nome}-${papel.quem}-gaveta.png`) });
          await p.keyboard.press("Escape");
          await dormir(500);

          // O botão flutuante abre as ações da tela.
          const fab = p.locator(".fab");
          if (await fab.count()) {
            await fab.first().tap();
            await dormir(600);
            const f = await p.evaluate(medir, { topo: ap.topo, base: ap.base });
            anota(!f.sobGestos.length, `${onde0}/fab`, `sob a barra de gestos: ${f.sobGestos.map((x) => `${x.sel} a ${x.base}px`).join(", ")}`);
            await p.screenshot({ path: join(PASTA, `${ap.nome}-${papel.quem}-fab.png`) });
            await p.keyboard.press("Escape");
            await dormir(400);
          }
        }
      } catch (e) {
        achados.push(`${onde0}: quebrou — ${e.message}`);
        await p.screenshot({ path: join(PASTA, `${ap.nome}-${papel.quem}-ERRO.png`) }).catch(() => {});
      } finally {
        await ctx.close();
        await browser.close();
      }
    }
  }
});

console.log(`\n${"=".repeat(60)}`);
if (!achados.length) console.log(`Nenhum achado. Prints em ${PASTA}/`);
else {
  console.log(`${achados.length} achado(s):`);
  for (const a of achados) console.log(`  ${a}`);
  console.log(`\nPrints em ${PASTA}/`);
}
process.exitCode = achados.length ? 1 : 0;
