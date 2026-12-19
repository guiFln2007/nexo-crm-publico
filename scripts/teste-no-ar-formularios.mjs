// Prova no PUBLICADO a tela Aquisição > Formulários, com dado de verdade.
//
//   FORM_TOKEN_FILE=<arquivo com o token> node scripts/teste-no-ar-formularios.mjs [--base=https://...]
//
// O que confere, pela API e NA TELA (navegador de verdade, com print):
//   1. o "Projeto 0 aos 100k" aparece ativo, com o link /aplicacao, sem o aviso
//      de MVP;
//   2. uma aplicação de teste entra e aparece nos números do topo, em
//      "Entradas recentes" e em "Ver todas", com score, etapa e as 9 respostas;
//   3. SDR não lê a rota (403);
//   4. depois de apagar o lead de teste, a entrada some da API e da tela, e
//      os números voltam ao que eram.
//
// Push: os dois modos de teste da rota mandam o aviso só para um endereço
// @nexo.local, que não tem aparelho. Ninguém da equipe é acordado. O lead e as
// contas de auditoria saem no `finally`, aconteça o que acontecer.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://axo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");
const TOKEN = LOCAL ? "" : readFileSync(process.env.FORM_TOKEN_FILE, "utf8").trim();
const SELO = Date.now().toString(36);
const EMAIL = `auditoria+form-${SELO}@nexo.local`;
const NOME = `Auditoria Formularios ${SELO}`;
const PASTA = "auditoria-celular/formularios";
mkdirSync(PASTA, { recursive: true });

const corpo = () => ({
  respostas: { objetivo: 2, momento: 3, faturamento: 1, trafego: 0, trava: [0, 2], tempo: 2, porque_agora: "Teste automatico de auditoria, apagado em seguida.", investimento: 3, inicio: 0 },
  contato: { nome: NOME, whatsapp: "11900000123", email: EMAIL, instagram: "@auditoria.axo" },
  utm: { utm_source: "auditoria", utm_campaign: "teste-formularios" }, site: "", t: 8000,
});

let falhas = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✔" : "✖"} ${msg}`); if (!cond) falhas++; };

await comContasDeAuditoria(async (vars) => {
  const login = async (email, senha) => {
    const r = await fetch(`${BASE}/api/auth`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ action: "login", email, password: senha }),
    });
    if (!r.ok) throw new Error(`login falhou: ${r.status}`);
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  };
  const cookie = await login(vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);
  const ler = async () => { const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } }); if (!r.ok) throw new Error(`leitura ${r.status}`); return r.json(); };
  const painel = async (c = cookie) => { const r = await fetch(`${BASE}/api/formularios`, { headers: { cookie: c } }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
  const mandar = async (type, payload, revision) => {
    const r = await fetch(`${BASE}/api/crm`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie }, body: JSON.stringify({ type, payload, revision }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `${type} ${r.status}`); return j;
  };
  const leadsDeTeste = (state) => {
    const ids = state.contacts.filter((c) => c.email === EMAIL).map((c) => c.id);
    return state.deals.filter((d) => ids.includes(d.contactId));
  };

  const navegador = await chromium.launch({ args: ["--mute-audio"] });
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 1000 } });
  const [nome, valor] = cookie.split("; ").find((c) => c.startsWith("nexo_sessao="))?.split(/=(.*)/s) ?? [];
  await ctx.addCookies([{ name: nome, value: valor, url: BASE, secure: true, httpOnly: true, sameSite: "Lax" }]);
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  const abrirTela = async () => {
    await pagina.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    try { await pagina.waitForSelector(".sidebar, .topbar", { timeout: 30000 }); }
    catch (e) {
      await pagina.screenshot({ path: `${PASTA}/x-nao-abriu.png` }).catch(() => {});
      const texto = await pagina.locator("body").innerText().catch(() => "");
      console.log(`  a tela não abriu em ${pagina.url()} · "${texto.replace(/\s+/g, " ").slice(0, 160)}"`);
      throw e;
    }
    await pagina.evaluate(() => { window.location.hash = "forms"; });
    await pagina.waitForSelector(".formularios .g-metrics", { timeout: 30000 });
  };
  const numero = async (rotulo) => Number(await pagina.locator(".g-metric", { hasText: rotulo }).locator("strong").innerText());

  let antes;
  try {
    // ---- antes ----
    const p0 = await painel();
    ok(p0.status === 200, `GET /api/formularios como dono → ${p0.status}`);
    antes = p0.d.totais;
    const f0 = p0.d.formularios?.find((f) => f.nome === "Projeto 0 aos 100k");
    ok(f0 && f0.link === "/aplicacao" && f0.ativo && f0.operacao === "Mentoria AdsBorba", "Projeto 0 aos 100k ativo, na Mentoria AdsBorba, link /aplicacao");
    console.log(`  antes: ${JSON.stringify(antes)}`);

    await abrirTela();
    const texto0 = await pagina.locator(".formularios").innerText();
    ok(!/MVP|neste navegador/i.test(texto0), "sem aviso de MVP / 'salvo neste navegador'");
    ok(await pagina.locator('[data-formulario="Projeto 0 aos 100k"]').isVisible(), "card do Projeto 0 aos 100k na tela");
    ok((await pagina.locator('[data-formulario="Projeto 0 aos 100k"] code').innerText()).endsWith("/aplicacao"), "link público no card");
    ok(await pagina.getByRole("button", { name: /Criar formulário · em breve/ }).isDisabled(), "Criar formulário desabilitado, com 'em breve'");
    ok(await numero("Respostas recebidas") === antes.respostas, `card Respostas = ${antes.respostas} (igual à API)`);
    await pagina.screenshot({ path: `${PASTA}/1-antes.png`, fullPage: true });

    // ---- uma aplicação de teste ----
    const t0 = Date.now();
    const r = await fetch(`${BASE}/api/aplicacao`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, ...(TOKEN ? { "x-nexo-form-token": TOKEN, "x-nexo-teste-push": "ninguem@nexo.local" } : {}) },
      body: JSON.stringify(corpo()),
    });
    ok(r.status === 200, `envio da aplicação de teste → ${r.status} em ${Date.now() - t0} ms`);
    const { state } = await ler();
    const deal = leadsDeTeste(state)[0];
    ok(!!deal, "lead criado no CRM");

    const p1 = await painel();
    const e1 = p1.d.entradas?.find((e) => e.dealId === deal?.id);
    ok(!!e1, "a resposta aparece na API");
    if (e1) {
      ok(e1.score === 75 && e1.quente, `score ${e1.score}, quente (corte ${p1.d.corteQuente})`);
      ok(e1.etapaNome === "Em conversa", `etapa atual: ${e1.etapaNome}`);
      ok(e1.respostas.length === 9, `${e1.respostas.length} respostas guardadas`);
      ok(e1.utm.utm_campaign === "teste-formularios", "UTM guardada");
    }
    ok(p1.d.totais.respostas === antes.respostas + 1 && p1.d.totais.pessoas === antes.pessoas + 1 && p1.d.totais.quentes === antes.quentes + 1,
      `números +1: ${JSON.stringify(p1.d.totais)}`);

    // ---- na tela ----
    await abrirTela();
    const linha = pagina.locator(`.g-entradas [data-entrada="${deal?.id}"]`);
    await linha.waitFor({ timeout: 20000 });
    ok(await linha.isVisible(), "a resposta aparece em Entradas recentes");
    const textoLinha = await linha.innerText();
    ok(/75\/100/.test(textoLinha) && /Em conversa/.test(textoLinha), "com score e etapa na linha");
    ok(await numero("Respostas recebidas") === antes.respostas + 1, "card Respostas +1 na tela");
    ok(await numero("Interesse quente") === antes.quentes + 1, "card Interesse quente +1 na tela");
    ok(/Score 70 ou mais/.test(await pagina.locator(".g-metric", { hasText: "Interesse quente" }).innerText()), "critério do quente escrito no card");
    await pagina.screenshot({ path: `${PASTA}/2-com-resposta.png`, fullPage: true });

    await pagina.getByRole("button", { name: /Ver todas/ }).click();
    const naLista = pagina.locator(`table [data-entrada="${deal?.id}"]`);
    await naLista.waitFor({ timeout: 10000 });
    await pagina.getByLabel("Buscar nas respostas").fill(SELO);
    ok(await pagina.locator("table tbody tr").count() === 1, "busca na lista completa acha só a de teste");
    await naLista.getByRole("button", { name: "Respostas" }).click();
    const dialogo = pagina.getByRole("dialog");
    await dialogo.waitFor();
    ok((await dialogo.locator("dt").count()) >= 9 + 3, `diálogo com o contato e as respostas (${await dialogo.locator("dt").count()} campos)`);
    ok(/Por que agora/i.test(await dialogo.innerText()) || (await dialogo.locator("dd").count()) >= 12, "as perguntas abertas estão lá");
    await pagina.screenshot({ path: `${PASTA}/3-respostas.png`, fullPage: false });
    await dialogo.getByRole("button", { name: /Abrir lead/ }).click();
    await pagina.waitForFunction(() => location.hash === "#pipeline", null, { timeout: 10000 });
    ok(true, "Abrir lead leva ao pipeline com a ficha");
    await pagina.waitForTimeout(800);
    await pagina.screenshot({ path: `${PASTA}/4-ficha.png`, fullPage: false });

    // ---- permissão ----
    if (vars.AUDIT_SDR_EMAIL && vars.AUDIT_SDR_SENHA) {
      const sdr = await login(vars.AUDIT_SDR_EMAIL, vars.AUDIT_SDR_SENHA);
      const ps = await painel(sdr);
      ok(ps.status === 403 && !JSON.stringify(ps.d).includes(EMAIL), `SDR em /api/formularios → ${ps.status}, sem dado pessoal`);
      const pg = await painel(await login(vars.AUDIT_GESTAO_EMAIL, vars.AUDIT_GESTAO_SENHA));
      ok(pg.status === 200, `Gestor em /api/formularios → ${pg.status}`);
    } else console.log("  (sem conta de SDR de auditoria; permissão coberta pelo teste de unidade)");
  } finally {
    let { state, revision } = await ler();
    for (const d of leadsDeTeste(state)) {
      const k = await mandar("lead.lixeira", { dealId: d.id }, revision);
      const a = await mandar("lead.apagar", { dealId: d.id }, k.revision ?? revision + 1);
      revision = a.revision ?? revision + 2;
    }
    const fim = await ler();
    const sobrou = leadsDeTeste(fim.state).length + fim.state.contacts.filter((c) => c.email === EMAIL).length;
    ok(!sobrou, "lead de teste apagado");
    const p2 = await painel();
    ok(!JSON.stringify(p2.d).includes(EMAIL) && !JSON.stringify(p2.d).includes(SELO), "a resposta sumiu da API");
    if (antes) ok(JSON.stringify(p2.d.totais) === JSON.stringify(antes), `números de volta: ${JSON.stringify(p2.d.totais)}`);
    try {
      await abrirTela();
      ok(!(await pagina.locator(".formularios").innerText()).includes(SELO), "a resposta sumiu da tela");
      await pagina.screenshot({ path: `${PASTA}/5-depois-da-limpeza.png`, fullPage: true });
    } catch (e) { ok(false, `tela depois da limpeza: ${e.message}`); }
    ok(!erros.length, `console sem erro de página${erros.length ? `: ${erros.join(" | ")}` : ""}`);
    await navegador.close();
  }
}, { local: LOCAL });
if (falhas) { console.log(`\n${falhas} falha(s)`); process.exitCode = 1; } else console.log(`\ntudo certo · prints em ${PASTA}/`);
