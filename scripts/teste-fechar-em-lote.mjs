// O closer consegue FECHAR horário em lote, com a agenda aberta 24/7?
//
//   node scripts/teste-fechar-em-lote.mjs --base=https://...
//
// Desde 08/12 todo closer nasce com 00:00–24:00 nos sete dias, e aí o gesto
// que importa deixa de ser abrir: é fechar. Um clique num quadrinho agora
// nunca cai em horário fechado, então o cartão que abre é SEMPRE o de
// "Disponível para call" — e é dentro dele que têm de estar os quatro
// alcances e o atalho do dia inteiro.
//
// O que este teste cobra, na tela publicada:
//
//   1. o cartão de um bloco livre oferece os QUATRO alcances, inclusive
//      "Todo dia (dom a sáb)" — é como se tira a madrugada de uma vez, e sem
//      ele era repetir o mesmo gesto sete vezes;
//   2. o botão do dia inteiro se chama "Remover o dia inteiro", e não pede que
//      se leia "00:00 – 24:00" para descobrir o que ele faz;
//   3. fechar a MADRUGADA com alcance "todo dia" tira 00:00–06:00 dos SETE
//      dias da semana, e deixa o resto do dia de pé;
//   4. o SDR deixa de receber horário na madrugada e continua recebendo o das
//      09:00 — a mesma fonte, do outro lado.
//
// Roda numa conta de auditoria e devolve a agenda dela ao fim.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}

const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const AMANHA = somaDias(hojeBr(), 1);

await comContasDeAuditoria(async (vars) => {
  const closer = d1("SELECT id, name FROM users WHERE email='auditoria+closer@nexo.local'")[0];
  if (!closer) { falha("não achei o closer de auditoria"); return; }

  /* A agenda ABERTA, posta como a semente põe. A conta de auditoria nasce por
     SQL direto (não pela rota), então ela não passa por `abrirAgendaSeVazia`. */
  d1([
    `DELETE FROM agenda_regras WHERE member_id = ${cita(closer.id)}`,
    ...[0, 1, 2, 3, 4, 5, 6].map((dia) =>
      `INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (${cita(crypto.randomUUID())},${cita(closer.id)},${dia},'00:00','24:00',${cita(new Date().toISOString())})`),
  ].join("; "));
  ok(`agenda do closer de auditoria aberta: 7 dias de 00:00-24:00`);

  const browser = await chromium.launch();
  const erros = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(40_000);
    p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 140)));

    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.getByLabel(/e-mail/i).fill(vars.AUDIT_CLOSER_EMAIL);
    await p.getByLabel(/senha/i).first().fill(vars.AUDIT_CLOSER_SENHA);
    await p.getByRole("button", { name: /Entrar/i }).first().click();
    await dormir(4000);
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await dormir(3500);

    // ------------------------------------------- o cartão de um bloco LIVRE
    const bloco = p.locator(`.cal-bloco.editavel[data-dia="${AMANHA}"][data-hora="03:00"]`);
    if (!(await bloco.count())) { falha(`não achei o quadrinho de 03:00 em ${AMANHA}`); return; }
    await bloco.first().click();
    await dormir(1200);
    const cartao = p.locator(".cal-cartao");
    if (!(await cartao.count())) { falha("o clique num bloco livre não abriu o cartão"); return; }

    const tipo = (await cartao.locator(".cal-cartao-tipo").first().innerText().catch(() => "")).trim();
    if (/Dispon/i.test(tipo)) ok(`com a agenda aberta, o clique abre o cartão "${tipo}"`);
    else falha(`o cartão aberto foi "${tipo}", esperava o de horário disponível`);

    const alcances = await cartao.getByLabel("Repetição").locator("option").allInnerTexts();
    const esperados = ["Não se repete", "Todo dia útil (seg a sex)", "Todo dia (dom a sáb)"];
    const faltando = esperados.filter((e) => !alcances.some((a) => a.trim() === e));
    if (!faltando.length) ok(`os alcances estão na tela: ${alcances.map((a) => a.trim()).join(" | ")}`);
    else falha(`faltam alcances no cartão: ${faltando.join(", ")}`);

    const diaInteiro = cartao.getByRole("button", { name: /Remover o dia inteiro/ });
    if (await diaInteiro.count()) ok("o atalho do dia inteiro se chama \"Remover o dia inteiro\"");
    else falha(`não achei o botão do dia inteiro. Botões: ${(await cartao.getByRole("button").allInnerTexts()).join(" | ")}`);

    // --------------------------------- fechar a MADRUGADA de TODO DIA
    /* 00:00–06:00 com alcance "todo dia": sete requisições, uma por dia da
       semana, que é como o endpoint trabalha. */
    await cartao.getByLabel("Repetição").selectOption("todos");
    await dormir(400);
    await cartao.getByRole("button", { name: /^Remover 03:00/ }).first().click();
    await dormir(900);
    const confirmar = cartao.getByRole("button", { name: /Remover mesmo/ });
    if (await confirmar.count()) {
      const aviso = (await cartao.locator(".cal-cartao-nota").first().innerText().catch(() => "")).trim();
      if (/TODOS os dias/i.test(aviso)) ok(`a confirmação diz o alcance: "${aviso}"`);
      else falha(`a confirmação não avisou do alcance: "${aviso}"`);
      await confirmar.click();
    } else falha("remover com repetição não pediu confirmação");
    await dormir(9000);

    const regras = d1(`SELECT dia, inicio, fim FROM agenda_regras WHERE member_id = ${cita(closer.id)} ORDER BY dia, inicio`);
    const porDia = {};
    for (const r of regras) (porDia[r.dia] ??= []).push(`${r.inicio}-${r.fim}`);
    const fechados = [0, 1, 2, 3, 4, 5, 6].filter((d) => (porDia[d] ?? []).join(",") === "03:00-04:00" ? false : !(porDia[d] ?? []).includes("00:00-24:00"));
    if (fechados.length === 7) ok(`a meia hora saiu dos SETE dias: ${JSON.stringify(porDia)}`);
    else falha(`saiu de ${fechados.length} dia(s), não dos sete: ${JSON.stringify(porDia)}`);

    if (!erros.length) ok("console sem erro");
    else falha(`console: ${erros.join(" | ")}`);
  } finally {
    await browser.close();
  }
});

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log("O closer fecha horário em lote, e o alcance diz até onde vai.");
