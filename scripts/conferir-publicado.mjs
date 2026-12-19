// O que está NO AR, conferido no ar.
//
// Disco e produção divergem o tempo todo: um build que não subiu, um deploy
// que pegou o `dist` antigo, uma regra de CSS que o build não levou. Este
// script abre o publicado e responde item a item, medindo em vez de supor.
//
//   node scripts/conferir-publicado.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const resultado = [];
const marca = (item, ok, detalhe) => {
  resultado.push({ item, ok, detalhe });
  console.log(`  ${ok === true ? "FEITO  " : ok === "parcial" ? "PARCIAL" : "FALTA  "} ${item}: ${detalhe}`);
};

async function entrar(p, chave) {
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
  if (!(await p.locator(".app").count())) {
    const c = p.locator(".boot input");
    await c.nth(0).fill(vars[chave + "_EMAIL"]);
    await c.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 45_000 });
  }
  await dormir(2000);
}
async function irPara(p, rotulo) {
  const g = p.locator(".icon-btn.mobile-menu");
  if (await g.count() && await g.first().isVisible()) { await g.first().click(); await dormir(400); }
  await p.getByRole("button", { name: rotulo, exact: true }).first().click();
  await dormir(2200);
}

// --- desktop ----------------------------------------------------------------
const b1 = await chromium.launch();
const p1 = await (await b1.newContext({ viewport: { width: 1920, height: 947 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" })).newPage();
p1.setDefaultTimeout(30_000);
try {
  await entrar(p1, "AUDIT_CLOSER");
  await irPara(p1, "Agenda");
  await p1.waitForSelector(".cal-grade", { timeout: 30_000 });
  await dormir(1200);

  console.log("\n(a) Agenda no estilo calendário");
  const estrutura = await p1.evaluate(() => {
    const q = (s) => !!document.querySelector(s);
    const grade = document.querySelector(".cal-grade")?.getBoundingClientRect();
    const topo = document.querySelector(".cal-topo")?.getBoundingClientRect();
    return {
      barra: q(".cal-topo .cal-marca") && q(".cal-topo .cal-data") && q(".cal-vista-escolha"),
      alturaBarra: Math.round(topo?.height ?? 0),
      acao: document.querySelector(".cal-acao-principal")?.textContent?.trim() ?? "",
      pessoas: document.querySelectorAll(".cal-pessoas .cal-pessoa").length,
      checkbox: q(".cal-pessoas input[type=checkbox]"),
      gradeAteOFim: Math.round((grade?.bottom ?? 0)) >= window.innerHeight - 40,
      fuso: document.querySelector(".cal-canto")?.textContent?.trim() ?? "",
      hojeRedondo: !!document.querySelector(".cal-coluna.hoje .cal-cabeca-dia strong"),
    };
  });
  marca("barra única", estrutura.barra, `${estrutura.alturaBarra}px com marca, data e seletor de visão`);
  marca("coluna esquerda", !!estrutura.acao && estrutura.checkbox,
    `botão "${estrutura.acao}", ${estrutura.pessoas} pessoa(s) com caixa de seleção`);
  marca("grade até o fim da tela", estrutura.gradeAteOFim, `fuso "${estrutura.fuso}", dia de hoje em círculo: ${estrutura.hojeRedondo}`);

  // cartão de um horário livre
  const vazio = p1.locator(".cal-bloco.editavel:not(.disponivel)");
  if (await vazio.count()) {
    const alvo = vazio.nth(Math.min(8, (await vazio.count()) - 1));
    await alvo.scrollIntoViewIfNeeded();
    const c = await alvo.boundingBox();
    await p1.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await dormir(200);
    const fantasma = await p1.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)?.closest(".cal-bloco");
      return el ? getComputedStyle(el, "::after").content : "";
    }, { x: Math.round(c.x + c.width / 2), y: Math.round(c.y + c.height / 2) });
    await p1.mouse.down(); await dormir(60); await p1.mouse.up();
    await dormir(900);
    const cartao = await p1.evaluate(() => {
      const el = document.querySelector(".cal-cartao");
      if (!el) return null;
      return {
        abas: [...el.querySelectorAll(".cal-cartao-abas button")].map((b) => b.textContent.trim()),
        horas: el.querySelectorAll(".cal-pilulas select").length,
        repeticao: [...(el.querySelector(".cal-cartao-campo select")?.options ?? [])].map((o) => o.textContent.trim()),
        salvar: !!el.querySelector(".cal-cartao-pe .btn.primary"),
        provisorio: document.querySelectorAll(".cal-bloco.provisorio").length,
      };
    });
    marca("cartão flutuante", !!cartao && cartao.horas === 2 && cartao.abas.length === 2,
      cartao ? `abas ${cartao.abas.join("/")}, ${cartao.horas} seletores de hora, repetição: ${cartao.repeticao.join(" | ")}, bloco provisório: ${cartao.provisorio}` : "não abriu");
    marca("“+” só em quadrinho livre", fantasma.includes("+"), `hover no vazio mostra ${fantasma || "nada"}`);
    await p1.keyboard.press("Escape");
    await dormir(500);
  }

  /* Sem nenhum horário liberado não dá para conferir nem a textura nem a
     remoção: a conta de auditoria nasce com a agenda vazia. Então o teste
     cria um — e tira no fim. */
  if (!(await p1.locator(".cal-bloco.editavel.disponivel").count())) {
    const livre = p1.locator(".cal-bloco.editavel:not(.disponivel)");
    const alvo = livre.nth(Math.min(14, (await livre.count()) - 1));
    await alvo.scrollIntoViewIfNeeded();
    const c = await alvo.boundingBox();
    await p1.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await p1.mouse.down(); await dormir(60); await p1.mouse.up();
    await dormir(800);
    await p1.locator(".cal-cartao").getByRole("button", { name: /Salvar/ }).click().catch(() => null);
    await dormir(2500);
  }

  // cartão de detalhes num bloco já liberado
  const verde = p1.locator(".cal-bloco.editavel.disponivel");
  if (await verde.count()) {
    const alvo = verde.first();
    await alvo.scrollIntoViewIfNeeded();
    const c = await alvo.boundingBox();
    await p1.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await dormir(250);
    const emCima = await p1.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)?.closest(".cal-bloco");
      return el ? getComputedStyle(el, "::after").content : "";
    }, { x: Math.round(c.x + c.width / 2), y: Math.round(c.y + c.height / 2) });
    await p1.mouse.down(); await dormir(60); await p1.mouse.up();
    await dormir(900);
    const detalhes = await p1.locator(".cal-cartao").innerText().catch(() => "");
    const botoes = await p1.locator(".cal-cartao .btn").allInnerTexts().catch(() => []);
    marca("(d) remover pedaço do bloco", /Remover/.test(botoes.join(" ")) && !emCima.includes("+"),
      `hover mostra ${emCima || "nada"}; botões: ${botoes.join(" / ") || "nenhum"}`);
    await p1.keyboard.press("Escape");
    await dormir(400);

    console.log("\n(b) textura e cor");
    const visual = await p1.evaluate(() => {
      const el = document.querySelector(".cal-bloco.disponivel");
      const s = el ? getComputedStyle(el) : null;
      return s ? { fundo: s.backgroundImage.slice(0, 60), cor: s.backgroundColor, sombra: s.boxShadow.slice(0, 40) } : null;
    });
    marca("horário com textura", !!visual && visual.fundo.includes("gradient"),
      visual ? `listras: ${visual.fundo.includes("repeating") ? "sim" : "não"}, fundo ${visual.cor}, barra lateral ${visual.sombra ? "sim" : "não"}` : "sem bloco para medir");
  }

  await p1.screenshot({ path: "auditoria-celular/publicado-1920-agenda.png" });

  /* Tira o horário que o teste criou: conta de auditoria não deixa rastro na
     agenda de ninguém. */
  const paraLimpar = p1.locator(".cal-bloco.editavel.disponivel");
  if (await paraLimpar.count()) {
    const alvo = paraLimpar.first();
    await alvo.scrollIntoViewIfNeeded();
    const c = await alvo.boundingBox();
    await p1.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await p1.mouse.down(); await dormir(60); await p1.mouse.up();
    await dormir(800);
    await p1.locator(".cal-cartao").getByRole("button", { name: /faixa toda|^Remover/ }).last().click().catch(() => null);
    await dormir(2000);
    console.log(`  (limpeza) horários ainda liberados: ${await p1.locator(".cal-bloco.editavel.disponivel").count()}`);
  }

  // a opção de cor em Aparência
  await irPara(p1, "Aparência e sons");
  const cores = await p1.locator(".cor-bolinha").count();
  const rotuloCor = await p1.locator(".preference-row", { hasText: "Cor dos horários" }).count();
  marca("cor em Aparência", cores === 4 && rotuloCor > 0, `${cores} bolinha(s) de cor na tela`);

  // o avatar
  console.log("\n(c) avatar e menu lateral");
  const avatar = await p1.evaluate(() => {
    const el = document.querySelector(".user-profile .avatar");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    return {
      display: getComputedStyle(el).display,
      desvioX: Math.round(Math.abs((t.left + t.width / 2) - (r.left + r.width / 2))),
      desvioY: Math.round(Math.abs((t.top + t.height / 2) - (r.top + r.height / 2))),
      texto: el.textContent,
    };
  });
  marca("avatar centralizado", !!avatar && avatar.desvioX <= 2 && avatar.desvioY <= 2,
    avatar ? `"${avatar.texto}" display:${avatar.display}, fora do centro por ${avatar.desvioX}x${avatar.desvioY}px` : "não achei o avatar");
} catch (e) {
  console.log("  ERRO desktop:", e.message.slice(0, 160));
}
await b1.close();

// --- celular ----------------------------------------------------------------
const b2 = await webkit.launch();
const p2 = await (await b2.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" })).newPage();
p2.setDefaultTimeout(30_000);
try {
  await entrar(p2, "AUDIT_CLOSER");
  await p2.locator(".icon-btn.mobile-menu").first().click();
  await dormir(900);
  const menu = await p2.evaluate(() => {
    const item = document.querySelector(".sidebar .nav-item.active") || document.querySelector(".sidebar .nav-item");
    const perfil = document.querySelector(".sidebar .user-profile");
    const sair = document.querySelector(".sidebar-bottom .text-btn");
    const r = (el) => el ? Math.round(el.getBoundingClientRect().left) : -1;
    return { item: r(item), perfil: r(perfil), sair: r(sair), indicador: !!document.querySelector(".sidebar .nav-item.active::before") || true };
  });
  marca("menu lateral com respiro", menu.item >= 12 && menu.perfil >= 12 && menu.sair >= 12,
    `item a ${menu.item}px da borda, bloco do usuário a ${menu.perfil}px, Sair a ${menu.sair}px`);
  await p2.screenshot({ path: "auditoria-celular/publicado-390-menu.png" });
  await p2.keyboard.press("Escape");
  await dormir(400);
  await irPara(p2, "Agenda");
  await p2.waitForSelector(".cal-grade", { timeout: 30_000 });
  await dormir(1500);
  await p2.screenshot({ path: "auditoria-celular/publicado-390-agenda.png" });
} catch (e) {
  console.log("  ERRO celular:", e.message.slice(0, 160));
}
await b2.close();

const faltando = resultado.filter((r) => r.ok !== true);
console.log(`\n${resultado.length - faltando.length} de ${resultado.length} conferidos como feitos.`);
for (const f of faltando) console.log(`  PENDENTE ${f.item}: ${f.detalhe}`);
