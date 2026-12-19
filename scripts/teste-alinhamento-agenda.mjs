// A hora que a coluna mostra é a hora do quadrinho que está ao lado dela?
//
// O clique sempre gravou o horário do elemento que recebeu o evento — isto o
// teste de clique provou. Então, se o closer clica em "02:30" e o CRM grava
// 11:30, o que está errado é o DESENHO: a coluna das horas e a pista dos
// blocos contam alturas diferentes, e o rótulo que a pessoa usa para mirar
// aponta para outro bloco.
//
// Aqui a conta é direta: para cada rótulo de hora, qual bloco está na mesma
// altura da tela, e o que o `aria-label` dele diz.
//
//   node scripts/teste-alinhamento-agenda.mjs --base=https://...
import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const TELAS = [
  { nome: "1920", motor: chromium, perfil: { viewport: { width: 1920, height: 1080 } } },
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } } },
  { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
];
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];

for (const t of TELAS) {
  const browser = await t.motor.launch();
  const ctx = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(25_000);
  try {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 40_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);
      await campos.nth(1).fill(vars.AUDIT_CLOSER_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 40_000 });
    }
    const gaveta = p.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().click(); await dormir(450); }
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await p.waitForSelector(".cal-grade", { timeout: 25_000 });
    await dormir(2000);

    const medida = await p.evaluate(() => {
      const horas = [...document.querySelectorAll(".cal-horas .cal-hora")];
      const blocos = [...document.querySelectorAll(".cal-coluna .cal-pista")[0].querySelectorAll(".cal-bloco")];
      const fora = [];
      horas.forEach((h, i) => {
        const b = blocos[i];
        if (!b) return;
        const rh = h.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const rotulo = h.querySelector("b")?.textContent ?? "";
        const bloco = b.getAttribute("aria-label") || b.className;
        fora.push({ i, rotulo, topoHora: Math.round(rh.top), topoBloco: Math.round(rb.top), desvio: Math.round(rb.top - rh.top), bloco });
      });
      const alturas = {
        hora: Math.round(horas[0]?.getBoundingClientRect().height ?? 0),
        bloco: Math.round(blocos[0]?.getBoundingClientRect().height ?? 0),
        canto: Math.round(document.querySelector(".cal-canto")?.getBoundingClientRect().height ?? 0),
        cabeca: Math.round(document.querySelector(".cal-cabeca-dia")?.getBoundingClientRect().height ?? 0),
        pista: Math.round(document.querySelector(".cal-pista")?.getBoundingClientRect().height ?? 0),
        colunaHoras: Math.round(document.querySelector(".cal-horas")?.getBoundingClientRect().height ?? 0),
        blocos: blocos.length, horas: horas.length,
      };
      return { linhas: fora, alturas };
    });

    const { alturas, linhas } = medida;
    console.log(`\n${t.nome}: bloco ${alturas.bloco}px x hora ${alturas.hora}px · canto ${alturas.canto}px x cabeçalho ${alturas.cabeca}px · ${alturas.blocos} blocos x ${alturas.horas} horas · pista ${alturas.pista}px x coluna ${alturas.colunaHoras}px`);
    const piores = linhas.filter((l) => Math.abs(l.desvio) > 2);
    if (piores.length) {
      const ultimo = piores[piores.length - 1];
      console.log(`  ${piores.length} linha(s) desalinhada(s). Maior desvio: ${ultimo.desvio}px na linha ${ultimo.i} (rótulo "${ultimo.rotulo || '—'}" x bloco "${ultimo.bloco}")`);
      for (const l of piores.filter((x) => x.rotulo).slice(0, 4)) {
        console.log(`    rótulo ${l.rotulo} está em y=${l.topoHora}, e o bloco da mesma linha (${l.bloco}) em y=${l.topoBloco} — ${l.desvio}px`);
      }
      falhas.push(`${t.nome}: ${piores.length} linhas fora, desvio até ${Math.max(...piores.map((x) => Math.abs(x.desvio)))}px`);
    } else console.log("  coluna de horas e blocos alinhados em todas as linhas.");
  } catch (e) {
    console.log(`${t.nome}: ERRO ${e.message.slice(0, 160)}`);
    falhas.push(`${t.nome}: ${e.message.slice(0, 80)}`);
  }
  await browser.close();
}

console.log("");
if (!falhas.length) console.log("alinhamento ok nas três larguras.");
else for (const f of falhas) console.log(`FALHOU ${f}`);
process.exit(falhas.length ? 1 : 0);
