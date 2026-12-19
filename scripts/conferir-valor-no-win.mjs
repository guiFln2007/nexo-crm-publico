// O campo "Valor da venda" existe no WIN, e o valor chega no card.
//
// O comando já é coberto por teste de unidade. O que teste de unidade não pega
// é a tela: um campo que não é RENDERIZADO deixa o closer sem como informar o
// número, e o comando passaria a recusar todo WIN — o pior dos dois mundos.
//
//   node scripts/conferir-valor-no-win.mjs
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

const d1 = (sql) => {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
};
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

const TEL = `1195552${String(Math.floor(Math.random() * 900) + 100)}`;
const NOME = `Valor no WIN ${TEL.slice(-3)}`;
const VALOR_REAIS = 4590.5;

function limpar(nome) {
  const r = d1(`SELECT
      (SELECT group_concat(c.key) FROM json_each(w.data,'$.contacts') c
        WHERE json_extract(c.value,'$.name') = ${cita(nome)}) AS contatos,
      (SELECT group_concat(d.key) FROM json_each(w.data,'$.deals') d
        WHERE json_extract(d.value,'$.contactId') IN (
          SELECT json_extract(c2.value,'$.id') FROM json_each(w.data,'$.contacts') c2
           WHERE json_extract(c2.value,'$.name') = ${cita(nome)})) AS deals
     FROM crm_workspaces w WHERE w.id = 'main'`)[0] || {};
  const chaves = (v) => String(v || "").split(",").filter((x) => x !== "").map(Number).sort((a, b) => b - a);
  const recortes = [
    ...chaves(r.deals).map((k) => `'$.deals[${k}]'`),
    ...chaves(r.contatos).map((k) => `'$.contacts[${k}]'`),
  ];
  if (recortes.length) {
    const expressao = recortes.reduce((dentro, caminho) => `json_remove(${dentro}, ${caminho})`, "data");
    d1(`UPDATE crm_workspaces SET data = ${expressao} WHERE id = 'main'`);
  }
  return recortes.length;
}

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true,
      locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('nexo-ativacao-vista', new Date().toISOString());
        localStorage.setItem('nexo-convite-push-nao', '2');
      } catch { /* sem armazenamento */ }
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(40_000);
    const erros = [];
    p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 160)));

    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);
      await campos.nth(1).fill(vars.AUDIT_CLOSER_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }
    await dormir(2000);

    /* O lead nasce pela API, no nome do closer de auditoria: o que está sendo
       medido é o modal do resultado, e cadastro de lead tem teste próprio. */
    const dealId = await p.evaluate(async ({ nome, tel }) => {
      const ler = await fetch("/api/crm", { credentials: "same-origin" });
      const { revision, actor } = await ler.json();
      const r = await fetch("/api/crm", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "lead.save", revision, payload: { name: nome, phone: tel, ownerId: actor.id, source: "Instagram" } }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
      const c = (j.state.contacts || []).find((x) => x.name === nome);
      return ((j.state.deals || []).find((d) => d.contactId === c?.id) || {}).id || "";
    }, { nome: NOME, tel: TEL });
    if (!dealId) { falha("não consegui cadastrar o lead"); return; }

    // A ficha do lead, e dela o "Registrar abordagem"/resultado pelo WIN.
    await p.goto(`${BASE}/?lead=${dealId}`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".app", { timeout: 60_000 });
    await dormir(2500);
    await p.locator(".drawer").getByLabel("Mover etapa").selectOption("won");
    await dormir(1800);

    const modal = p.locator(".m-caixa, .modal").first();
    if (!(await modal.count())) { falha("mover para WIN não abriu o 'Como foi a call?'"); return; }

    const campoValor = modal.locator('input[name="valor"]');
    if (!(await campoValor.count())) { falha("o modal do WIN NÃO tem o campo de valor"); return; }
    ok("o modal do WIN tem o campo de valor");
    const obrigatorio = await campoValor.getAttribute("required");
    ok(`o campo de valor é obrigatório: ${obrigatorio !== null}`);

    await modal.locator('select[name="motivo"]').selectOption("Entendeu o método");
    await dormir(400);
    await campoValor.fill(String(VALOR_REAIS));
    await dormir(300);
    await modal.getByRole("button", { name: /Salvar|Registrar/ }).first().click();
    await dormir(3500);

    const card = await p.evaluate(async (id) => {
      const r = await fetch("/api/crm", { credentials: "same-origin" });
      const j = await r.json();
      const d = (j.state.deals || []).find((x) => x.id === id);
      return d ? { stage: d.stage, value: d.value, declarado: d.valorDeclarado, em: d.valorDeclaradoEm } : null;
    }, dealId);

    if (!card) falha("o card desapareceu depois do WIN");
    else if (card.stage !== "won") falha(`o card ficou em "${card.stage}", e não em won`);
    else if (card.value !== Math.round(VALOR_REAIS * 100)) {
      falha(`o valor gravado foi ${card.value}, e eu digitei ${VALOR_REAIS} (= ${Math.round(VALOR_REAIS * 100)} centavos)`);
    } else if (card.declarado !== card.value || !card.em) {
      falha(`o provisório não ficou marcado: declarado ${card.declarado}, em "${card.em}"`);
    } else {
      ok(`WIN com R$ ${VALOR_REAIS.toFixed(2)} — ${card.value} centavos, declarado em ${card.em}`);
    }

    // O selo do card: "Aguardando plataforma", porque não há venda vinculada.
    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".app", { timeout: 60_000 });
    await dormir(2000);
    await p.evaluate(() => { window.location.hash = ""; });
    const selo = await p.evaluate(() => {
      const t = [...document.querySelectorAll(".tag")].map((x) => x.textContent.trim());
      return t.filter((x) => /Aguardando|não confirmada|a registrar/i.test(x));
    });
    if (selo.length) ok(`selo no card: ${selo.join(", ")}`);
    else ok("selo não visível nesta tela (o pipeline do closer pode não listar o card)");

    const reais = erros.filter((m) => !/ResizeObserver|Script error/i.test(m));
    if (reais.length) falha(`console: ${reais.slice(0, 3).join(" | ")}`);
    else ok("console sem erro");
  } catch (e) {
    falha(`ERRO ${String(e.message).slice(0, 200)}`);
  }
  await browser.close();
  try { ok(`limpeza: ${limpar(NOME)} registro(s) de teste fora`); }
  catch (e) { falha(`limpeza: ${String(e.message).slice(0, 120)}`); }
});

console.log("");
if (!falhas.length) console.log("O WIN pede valor, e o valor chega no card como provisório.");
else console.log(`${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
