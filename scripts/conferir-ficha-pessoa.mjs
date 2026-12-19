// A ficha de uma pessoa, aberta no CRM publicado.
//
// Existe por um motivo específico: a ficha é um MODAL, e modal só quebra
// quando alguém abre. `curl 200` e o build passando não dizem nada sobre ela —
// um `ReferenceError` no render derruba a árvore do React e o servidor
// continua respondendo 200 com a casca da página.
//
// Em 28/11 os campos de comissão saíram da ficha (a regra virou a divisão de
// um bolo só, e os percentuais foram para Administração > Divisão e comissões).
// Sobrou a marca de Sênior. É isso que esta conferência cobra, e de quebra que
// salvar a ficha não apaga nada do que já estava lá.
//
//   node scripts/conferir-ficha-pessoa.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const PASTA = "auditoria-celular/ficha";
mkdirSync(PASTA, { recursive: true });

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 950 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  const erros = [];
  p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)));

  try {
    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
      await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }

    /* A pessoa de teste é uma conta de AUDITORIA: a ficha é salva de verdade
       no fim, e salvar a ficha de alguém da equipe por causa de um teste é o
       tipo de coisa que ninguém percebe e todo mundo paga depois. */
    const antes = await p.evaluate(async () => {
      const e = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
      return (e.state?.members ?? []).find((m) => /^Auditoria Closer$/.test(m.name)) ?? null;
    });
    if (!antes) { falha("não achei a conta de auditoria para abrir a ficha"); return; }

    await p.evaluate("window.location.hash='team'");
    await p.waitForTimeout(3000);
    const linha = p.locator(".admin-pessoa").filter({ hasText: "Auditoria Closer" });
    if (!(await linha.count())) { falha("a pessoa de auditoria não aparece na Equipe"); return; }
    await linha.locator(".admin-pessoa-acoes .icon-btn").first().click();
    await p.waitForTimeout(500);
    await p.locator(".admin-menu > button", { hasText: /Editar cargo e função/ }).click();
    await p.waitForSelector(".m-caixa", { timeout: 20_000 });
    await p.waitForTimeout(800);

    const texto = (await p.locator(".m-caixa").innerText()).replace(/\s+/g, " ");
    await p.screenshot({ path: `${PASTA}/ficha-pessoa.png` });

    if (/Sênior/.test(texto)) ok("a ficha abre e tem a marca de Sênior");
    else falha(`a ficha abriu sem a marca de Sênior: "${texto.slice(0, 200)}"`);
    for (const sumido of ["venda só dele", "venda delegada", "% como SDR", "% como closer"]) {
      if (texto.toLowerCase().includes(sumido.toLowerCase())) falha(`o campo "${sumido}" ainda está na ficha`);
    }
    if (!falhas.length) ok("e os campos de percentual saíram dela");
    if (/Divisão e comissões/.test(texto)) ok("e ela aponta para onde os percentuais foram");
    else falha("a ficha não diz onde os percentuais passaram a morar");

    /* Salvar sem mexer em nada NÃO pode mudar nada: `member.save` remonta a
       ficha a partir do que o formulário manda, e um campo que a tela deixou
       de enviar vira um campo apagado.
       A direção que importa é a de PERDER: sênior que vira comum ao abrir e
       salvar a ficha é alguém que para de receber sem ninguém notar. O
       contrário (`undefined` virando `false`) é só o campo nascendo explícito,
       e por isso a comparação é de valor VERDADEIRO, não de forma. */
    await p.locator(".m-rodape .btn.primary").click();
    await p.waitForTimeout(2500);
    const leMembro = async (id) => p.evaluate(async (x) => {
      const e = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
      return (e.state?.members ?? []).find((m) => m.id === x) ?? null;
    }, id);
    const depois = await leMembro(antes.id);

    const comparar = (a, b) => {
      const texto = ["name", "email", "role", "funcao"];
      const bool = ["active", "allLeads", "finance", "export", "senior"];
      return [
        ...texto.filter((c) => (a?.[c] ?? "") !== (b?.[c] ?? "")),
        ...bool.filter((c) => !!a?.[c] !== !!b?.[c]),
      ];
    };
    const mudou = comparar(antes, depois);
    const operacoes = JSON.stringify(antes.projects ?? []) === JSON.stringify(depois?.projects ?? []);
    if (!mudou.length && operacoes) ok("salvar sem mexer em nada não muda nada na ficha");
    else falha(`salvar mudou: ${mudou.join(", ")}${operacoes ? "" : " e as operações"}`);

    /* E agora a direção perigosa, de verdade: com a pessoa marcada como
       SÊNIOR, abrir e salvar a ficha tem de deixá-la sênior. */
    await p.evaluate(async (m) => {
      const e = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
      await fetch("/api/crm", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "member.save", revision: e.revision, payload: { ...m, senior: true } }),
      });
    }, depois ?? antes);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".app", { timeout: 60_000 });
    await p.evaluate("window.location.hash='team'");
    await p.waitForTimeout(3000);
    await p.locator(".admin-pessoa").filter({ hasText: "Auditoria Closer" }).locator(".admin-pessoa-acoes .icon-btn").first().click();
    await p.waitForTimeout(500);
    await p.locator(".admin-menu > button", { hasText: /Editar cargo e função/ }).click();
    await p.waitForSelector(".m-caixa", { timeout: 20_000 });
    await p.waitForTimeout(800);
    const marcado = await p.locator('.m-caixa input[type="checkbox"]').evaluateAll(
      (els) => els.some((e) => (e.closest("label")?.textContent || "").includes("Sênior") && e.checked));
    if (marcado) ok("a ficha de quem é sênior abre com a marca LIGADA");
    else falha("a ficha de um sênior abriu com a marca desligada");
    await p.locator(".m-rodape .btn.primary").click();
    await p.waitForTimeout(2500);
    const aindaSenior = await leMembro(antes.id);
    if (aindaSenior?.senior) ok("e salvar a ficha não tira o sênior de ninguém");
    else falha("SALVAR A FICHA DE UM SÊNIOR O TORNOU COMUM — ele pararia de receber");

    if (erros.length) falha(`console: ${erros.slice(0, 3).join(" | ")}`);
    else ok("nenhum erro de JS");
  } finally {
    await navegador.close();
  }
});

console.log("");
if (!falhas.length) console.log(`A ficha da pessoa está de pé. Print em ${PASTA}/`);
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : 0;
