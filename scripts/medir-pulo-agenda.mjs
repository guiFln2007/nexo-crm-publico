// A tela "Para quem é a call?" pulando sozinha no celular (15/12, vídeo do SDR).
//
// Abre a Agenda como SDR num iPhone emulado (WebKit, toque), fica parado
// olhando e mede a cada 100 ms: rolagem da página, posição do cabeçalho, do
// título e do primeiro card, e a altura do documento. Se alguma dessas mexer
// sem ninguém encostar na tela, o script diz quem mudou de tamanho no mesmo
// instante. Depois toca no card do primeiro closer e confere que abriu a agenda
// DELE.
//
//   node scripts/medir-pulo-agenda.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, p) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : p; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const LOCAL = BASE.includes("127.0.0.1");
const SEGUNDOS = Number(arg("segundos", "12"));
const ALTURA = Number(arg("altura", "664"));
const PASTA = join("auditoria-celular", "pulo-agenda");
mkdirSync(PASTA, { recursive: true });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

await comContasDeAuditoria(async (vars) => {
  const browser = await webkit.launch();
  let falhou = false;
  try {
    const ctx = await browser.newContext({
      ...devices["iPhone 13"], viewport: { width: 390, height: ALTURA }, isMobile: true, hasTouch: true,
      ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      recordVideo: { dir: PASTA, size: { width: 390, height: ALTURA } },
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(25_000);
    const erros = [];
    p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)));
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_SDR_EMAIL);
      await c.nth(1).fill(vars.AUDIT_SDR_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await p.evaluate(() => { try { localStorage.removeItem("nexo-agenda-closer"); localStorage.setItem("nexo-convite-push-nao", "2"); localStorage.setItem("nexo-ativacao-vista", new Date().toISOString()); } catch {} });
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(".app", { timeout: 45_000 });
    await dormir(1500);
    // fecha o convite de aviso se estiver por cima
    for (const nome of [/agora não/i, /depois/i, /dispensar/i]) {
      const b = p.getByRole("button", { name: nome });
      if (await b.count() && await b.first().isVisible().catch(() => false)) await b.first().tap().catch(() => null);
    }
    const gaveta = p.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().tap(); await dormir(500); }
    await p.getByRole("button", { name: "Agenda", exact: true }).first().tap();
    await p.waitForSelector(".cal-escolha-card", { timeout: 30_000 });
    await dormir(800);

    await p.evaluate(() => {
      window.__amostras = [];
      window.__mud = [];
      const mo = new MutationObserver((ms) => {
        for (const m of ms) {
          const alvo = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          window.__mud.push({ t: Math.round(performance.now()), tipo: m.type, alvo: (alvo?.className?.toString?.() || alvo?.tagName || "").slice(0, 60), add: m.addedNodes.length, rem: m.removedNodes.length });
        }
      });
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
      const ro = new ResizeObserver((es) => { for (const e of es) window.__mud.push({ t: Math.round(performance.now()), tipo: "resize", alvo: (e.target.className?.toString?.() || e.target.tagName).slice(0, 60), h: Math.round(e.contentRect.height) }); });
      for (const el of document.querySelectorAll(".app, .app *")) {
        const cs = getComputedStyle(el);
        if (el.closest(".cal-escolha-card")) continue;
        if (cs.display !== "none") ro.observe(el);
      }
      const top = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; };
      window.__timer = setInterval(() => {
        const se = document.scrollingElement;
        const rolavel = [...document.querySelectorAll(".app *")].filter((e) => e.scrollTop > 0).map((e) => `${e.className.toString().slice(0, 30)}=${e.scrollTop}`);
        window.__amostras.push({
          t: Math.round(performance.now()), y: Math.round(window.scrollY), alt: se.scrollHeight, vv: Math.round(window.visualViewport?.offsetTop || 0),
          topo: top(".topbar"), titulo: top(".cal-escolha-topo h2"), card: top(".cal-escolha-card"), rol: rolavel.join(" "),
        });
      }, 100);
    });
    await dormir(SEGUNDOS * 1000);
    const { amostras, mud } = await p.evaluate(() => { clearInterval(window.__timer); return { amostras: window.__amostras, mud: window.__mud }; });

    const chave = (a) => `${a.y}|${a.alt}|${a.topo}|${a.titulo}|${a.card}|${a.rol}`;
    const distintos = [...new Set(amostras.map(chave))];
    console.log(`amostras: ${amostras.length}, estados distintos: ${distintos.length}`);
    for (const d of distintos.slice(0, 12)) console.log("  y|altura|topbar|titulo|card|rolagens =", d);
    const t0 = amostras[0]?.t ?? 0;
    const relevantes = mud.filter((m) => m.t >= t0);
    console.log(`mutações/resizes durante a observação: ${relevantes.length}`);
    const resumo = {};
    for (const m of relevantes) { const k = `${m.tipo} ${m.alvo}${m.h != null ? "" : ""}`; resumo[k] = (resumo[k] || 0) + 1; }
    console.log(Object.entries(resumo).sort((a, b) => b[1] - a[1]).slice(0, 20));
    if (distintos.length > 1) { falhou = true; console.log("PULOU: a tela mudou de lugar sem toque."); }

    /* O último closer tem de ser alcançável rolando a página. Com a lista
       dentro da caixa de altura fixa ele ficava cortado pelo overflow, e o
       arrasto mexia a página inteira em vez da lista. */
    const fim = await p.evaluate(async () => {
      const cards = [...document.querySelectorAll(".cal-escolha-card")];
      const ultimo = cards[cards.length - 1];
      const pagina = document.querySelector(".page-agenda");
      const cortadoAntes = ultimo.getBoundingClientRect().bottom > pagina.getBoundingClientRect().bottom + 1
        && getComputedStyle(pagina).overflow !== "visible";
      window.scrollTo(0, document.scrollingElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 400));
      const r = ultimo.getBoundingClientRect();
      const fab = document.querySelector(".fab")?.getBoundingClientRect();
      return { cards: cards.length, nome: ultimo.querySelector("strong").textContent.trim(), cortadoAntes,
        visivel: r.top >= 0 && r.bottom <= window.innerHeight, baixo: Math.round(r.bottom), alturaJanela: window.innerHeight,
        sobFab: !!fab && fab.top < r.bottom && fab.bottom > r.top && fab.left < r.right };
    });
    console.log("último card:", fim);
    if (fim.cortadoAntes || !fim.visivel) { falhou = true; console.log("O ÚLTIMO CLOSER NÃO É ALCANÇÁVEL"); }

    /* toque no ÚLTIMO card, depois de rolar: tem de abrir a agenda dele — é o
       caso do vídeo, em que o toque abriu outro closer. */
    const nome = fim.nome;
    await p.locator(".cal-escolha-card").last().tap();
    await dormir(1200);
    const aberto = await p.locator(".cal-de-quem").first().textContent().catch(() => "");
    console.log(`toquei em "${nome}", abriu: "${(aberto || "").trim().slice(0, 60)}"`);
    if (!aberto.includes(nome)) { falhou = true; console.log("ABRIU O CLOSER ERRADO"); }
    await p.screenshot({ path: join(PASTA, "depois-do-toque.png") });
    console.log("erros na página:", erros.length ? erros : "nenhum");
    await ctx.close();
  } finally {
    await browser.close();
  }
  process.exitCode = falhou ? 1 : 0;
}, { local: LOCAL });
