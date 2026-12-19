// A Agenda do closer, olhada nas três larguras que ele usa.
//
// Três coisas que só o print mostra: se o horário marcado SALTA aos olhos (o
// verde fraco de antes sumia no fundo escuro), se a coluna das horas está
// alinhada com as linhas da grade, e se a grade abre rolada no expediente em
// vez da meia-noite.
//
//   node scripts/prints-agenda.mjs --rodada=depois
//   node scripts/prints-agenda.mjs --quem=sdr      (a visão de quem marca)
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const RODADA = arg("rodada", "antes");
const QUEM = arg("quem", "closer");
const PASTA = join("auditoria-celular", RODADA, "agenda");

const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = { dono: "AUDIT_DONO", sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER" }[QUEM];

const TELAS = [
  // 947 de altura é a janela do monitor dele, com a barra do navegador.
  { nome: "1920", motor: chromium, perfil: { viewport: { width: 1920, height: 947 } }, toque: false },
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, toque: false },
  { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, toque: true },
];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(PASTA, { recursive: true });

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
      await campos.nth(0).fill(vars[CHAVE + "_EMAIL"]);
      await campos.nth(1).fill(vars[CHAVE + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 40_000 });
    }
    const gaveta = p.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) {await gaveta.first().click(); await dormir(450);}
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await p.waitForSelector(".cal-grade", { timeout: 25_000 });
    await dormir(2200);

    // Onde a grade abriu: zero é meia-noite na primeira linha.
    const rolagem = await p.locator(".cal-grade").evaluate((el) => ({
      scrollTop: Math.round(el.scrollTop),
      // Que hora está na primeira linha visível, com bloco de 34px e meia hora
      // por linha.
      horaNoTopo: Math.floor(el.scrollTop / 34) / 2,
    }));
    await p.screenshot({ path: join(PASTA, `${t.nome}-abriu.png`) });
    // Quantas horas cabem sem rolar, e onde a grade começa: os dois números
    // que o print de 24/11 mostrou errados (grade na metade da tela).
    const espaco = await p.evaluate(() => {
      const g = document.querySelector(".cal-grade");
      const r = g.getBoundingClientRect();
      const bloco = document.querySelector(".cal-bloco")?.getBoundingClientRect().height || 34;
      const cabeca = document.querySelector(".cal-cabeca-dia")?.getBoundingClientRect().height || 0;
      return {
        topo: Math.round(r.top), altura: Math.round(r.height),
        horas: Math.round(((r.height - cabeca) / bloco / 2) * 10) / 10,
      };
    });
    console.log(`  grade começa em y=${espaco.topo}, altura ${espaco.altura}px, ${espaco.horas} horas visíveis sem rolar`);

    // Marca um horário e captura o verde, a animação e o aviso.
    const vazio = p.locator(".cal-bloco.editavel:not(.disponivel)");
    if (await vazio.count()) {
      const alvo = vazio.nth(Math.min(6, (await vazio.count()) - 1));
      await alvo.scrollIntoViewIfNeeded();
      if (!t.toque) {
        await alvo.hover();
        await dormir(250);
        await p.screenshot({ path: join(PASTA, `${t.nome}-hover.png`) });
        await alvo.click();
      } else {
        await alvo.tap();
      }
      await dormir(1400);
      await p.screenshot({ path: join(PASTA, `${t.nome}-marcado.png`) });
      const aviso = await p.locator(".toast").innerText().catch(() => "(sem aviso)");
      const verde = await p.locator(".cal-bloco.disponivel").first()
        .evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => "?");
      console.log(`${t.nome}: abriu em ${rolagem.horaNoTopo}h (scroll ${rolagem.scrollTop}px) · verde ${verde} · aviso: ${aviso.replace(/\s+/g, " ").slice(0, 80)}`);
      // Desfaz pelo próprio aviso, para não deixar horário de teste na agenda.
      const desfazer = p.locator(".toast-desfazer");
      if (await desfazer.count()) {
        await desfazer.click();
        await dormir(1200);
        await p.screenshot({ path: join(PASTA, `${t.nome}-desfeito.png`) });
      }
    } else {
      console.log(`${t.nome}: abriu em ${rolagem.horaNoTopo}h (scroll ${rolagem.scrollTop}px) · sem bloco editável (papel ${QUEM})`);
    }
  } catch (e) {
    console.log(`${t.nome}: ERRO ${e.message.slice(0, 140)}`);
    await p.screenshot({ path: join(PASTA, `${t.nome}-erro.png`) }).catch(() => null);
  }
  await browser.close();
}
console.log(`prints em ${PASTA}`);
