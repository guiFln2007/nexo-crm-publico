// Mede o tranco da Visão geral ao trocar Operação <-> Meu desempenho.
//
// "Os cards encolhem, crescem e mudam de lugar" é CLS (Cumulative Layout
// Shift), e CLS se mede, não se adivinha: o `PerformanceObserver` de
// `layout-shift` entrega o quanto a tela andou E QUAL elemento andou
// (`entry.sources`). Sem a segunda parte, consertar é tentativa e erro.
//
// A conta começa DEPOIS de a tela estar parada: o que interessa é o tranco da
// TROCA, não o da primeira pintura.
//
//   node scripts/medir-troca-visao.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LARGURAS = [
  { nome: "1440", viewport: { width: 1440, height: 900 } },
  { nome: "390", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
];

/* Instalado ANTES de qualquer clique, e zerado quando a medição começa. */
const ESPIAO = `
window.__shift = {total: 0, culpados: []};
new PerformanceObserver((lista) => {
  for (const e of lista.getEntries()) {
    if (e.hadRecentInput) continue;
    window.__shift.total += e.value;
    for (const s of (e.sources || [])) {
      const n = s.node;
      if (!n || !n.getAttribute) continue;
      const classe = (n.getAttribute('class') || '').split(' ').slice(0, 3).join('.');
      window.__shift.culpados.push({
        quem: (n.tagName || '?').toLowerCase() + (classe ? '.' + classe : ''),
        valor: Number(e.value.toFixed(4)),
        de: [Math.round(s.previousRect.y), Math.round(s.previousRect.height)],
        para: [Math.round(s.currentRect.y), Math.round(s.currentRect.height)],
      });
    }
  }
}).observe({type: 'layout-shift', buffered: true});
`;

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const resultados = [];
  try {
    for (const perfil of LARGURAS) {
      const ctx = await navegador.newContext({ ...perfil, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
      await ctx.addInitScript(ESPIAO);
      const p = await ctx.newPage();
      await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });

      // Login. A espera pelos DOIS seletores é o que evita preencher um
      // formulário que ainda não existe — e também serve a quem já está logado.
      await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
      if (!(await p.locator(".app").count())) {
        const campos = p.locator(".boot input");
        await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
        await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);
        await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
        await p.waitForSelector(".app", { timeout: 60_000 });
      }
      await p.evaluate("window.location.hash = 'dashboard'");
      await p.waitForSelector(".overview-summary", { timeout: 60_000 });
      /* A primeira busca do dashboard passa de um segundo. Medir antes dela
         terminar contaria o tranco da PINTURA, que não é o que se quer. */
      await p.waitForTimeout(4000);

      /* A geometria de TODO elemento visível, com duas casas decimais.
         O `layout-shift` às vezes entrega o deslocamento sem dizer de quem é
         (`sources` vazio), e aí não há o que consertar: este retrato, tirado
         antes e depois, diz exatamente quem andou — inclusive por fração de
         pixel, que é o que sobra quando a caixa segue a largura do texto. */
      const retrato = () => p.evaluate(() => {
        const mapa = {};
        let i = 0;
        for (const el of document.querySelectorAll(".main *")) {
          const r = el.getBoundingClientRect();
          if (!r.width && !r.height) continue;
          const classe = (el.getAttribute("class") || "").split(" ").slice(0, 2).join(".");
          mapa[`${i++}:${el.tagName.toLowerCase()}${classe ? "." + classe : ""}`] =
            [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(",");
        }
        return mapa;
      });

      const medir = async (rotulo, acao) => {
        await p.evaluate(() => { window.__shift = { total: 0, culpados: [] }; });
        const geoAntes = await retrato();
        const antes = await p.evaluate(() => {
          const alvo = document.querySelector(".overview-summary");
          const cartoes = [...document.querySelectorAll(".overview-summary .metric")];
          return {
            altura: document.body.scrollHeight,
            grade: alvo ? getComputedStyle(alvo).gridTemplateColumns : "",
            cartoes: cartoes.map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }),
            legendas: [...document.querySelectorAll(".project-chart")].map((el) => ({
              h: Math.round(el.getBoundingClientRect().height),
              linhas: el.querySelectorAll(".project-legend tbody tr").length,
              texto: (el.querySelector(".project-legend")?.innerText || "").replace(/\s+/g, " ").slice(0, 120),
            })),
          };
        });
        await acao();
        await p.waitForTimeout(3500);
        const depois = await p.evaluate(() => {
          const alvo = document.querySelector(".overview-summary");
          const cartoes = [...document.querySelectorAll(".overview-summary .metric")];
          return {
            altura: document.body.scrollHeight,
            grade: alvo ? getComputedStyle(alvo).gridTemplateColumns : "",
            cartoes: cartoes.map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }),
            legendas: [...document.querySelectorAll(".project-chart")].map((el) => ({
              h: Math.round(el.getBoundingClientRect().height),
              linhas: el.querySelectorAll(".project-legend tbody tr").length,
              texto: (el.querySelector(".project-legend")?.innerText || "").replace(/\s+/g, " ").slice(0, 120),
            })),
            shift: window.__shift,
          };
        });
        const geoDepois = await retrato();
        const moveram = Object.keys(geoAntes)
          .filter((k) => geoDepois[k] && geoDepois[k] !== geoAntes[k])
          .map((k) => `${k}  ${geoAntes[k]} -> ${geoDepois[k]}`);
        const mesmosCartoes = JSON.stringify(antes.cartoes) === JSON.stringify(depois.cartoes);
        resultados.push({
          largura: perfil.nome, rotulo,
          cls: Number(depois.shift.total.toFixed(4)),
          alturaAntes: antes.altura, alturaDepois: depois.altura,
          gradeIgual: antes.grade === depois.grade,
          cartoesIguais: mesmosCartoes,
          cartoes: `${antes.cartoes.length} -> ${depois.cartoes.length}`,
          culpados: depois.shift.culpados.slice(0, 8),
          moveram: moveram.slice(0, 10),
          quantosMoveram: moveram.length,
          legendas: antes.legendas.map((a, i) => `painel ${i + 1}: ${a.linhas} linha(s) h${a.h} -> ${depois.legendas[i]?.linhas} linha(s) h${depois.legendas[i]?.h}`),
          texto: [antes.legendas.map((a) => a.texto).join(" || "), depois.legendas.map((a) => a.texto).join(" || ")],
        });
      };

      /* A chave é escrita uma vez e usada em dois lugares (a grade do desktop e a
         folha do celular), então existem DUAS no DOM: a invisível não aceita
         clique. */
      const chave = p.locator(".escopo-switch").locator("visible=true").locator("button");
      await medir("Operação -> Meu desempenho", () => chave.nth(1).click());
      await medir("Meu desempenho -> Operação", () => chave.nth(0).click());
      await ctx.close();
    }
  } finally {
    await navegador.close();
  }

  let pior = 0;
  for (const r of resultados) {
    pior = Math.max(pior, r.cls);
    console.log(`\n${r.largura}px · ${r.rotulo}`);
    console.log(`  CLS ${r.cls}${r.cls === 0 ? "  (zero)" : ""}`);
    console.log(`  altura da página ${r.alturaAntes} -> ${r.alturaDepois}${r.alturaAntes === r.alturaDepois ? "" : "  MUDOU"}`);
    console.log(`  cards ${r.cartoes} · grade ${r.gradeIgual ? "igual" : "MUDOU"} · posição e tamanho ${r.cartoesIguais ? "iguais" : "MUDARAM"}`);
    for (const l of r.legendas || []) console.log(`  ${l}`);
    for (const c of r.culpados) console.log(`    ${c.valor}  ${c.quem}  y/h ${c.de.join("/")} -> ${c.para.join("/")}`);
    console.log(`  elementos que mudaram de lugar ou tamanho: ${r.quantosMoveram}`);
    for (const m of r.moveram || []) console.log(`    ${m}`);
    if (r.cls > 0) { console.log(`    antes: ${r.texto[0]}`); console.log(`    depois: ${r.texto[1]}`); }
  }
  console.log(`\npior CLS da rodada: ${pior}`);
  if (pior > 0) process.exitCode = 1;
});
