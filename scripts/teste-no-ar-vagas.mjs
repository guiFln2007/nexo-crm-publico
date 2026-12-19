// Prova o recrutamento de SDR e Closer: a página /vagas preenchida num
// navegador de verdade (celular 390, como Closer), a candidatura na base
// Candidatos e na aba Formulários, as permissões e a limpeza.
//
//   FORM_TOKEN_FILE=<arquivo> node scripts/teste-no-ar-vagas.mjs [--base=https://...]
//   node scripts/teste-no-ar-vagas.mjs --local --base=http://127.0.0.1:5173
//
// Push: o envio da página passa pelo modo de teste da rota (token), que manda
// o aviso SÓ para a conta de auditoria e devolve quantos admins receberiam.
// Ninguém da equipe é acordado. Candidato e contas de auditoria saem no
// `finally`. Nada de dado real no log: a pessoa de teste é inventada.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://axo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");
const TOKEN = LOCAL ? "" : readFileSync(process.env.FORM_TOKEN_FILE, "utf8").trim();
const SELO = Date.now().toString(36);
const EMAIL = `auditoria+vaga-${SELO}@nexo.local`;
const NOME = `Auditoria Vagas ${SELO}`;
const PASTA = "auditoria-celular/vagas";
mkdirSync(PASTA, { recursive: true });

let falhas = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✔" : "✖"} ${msg}`); if (!cond) falhas++; };
const TEXTO = "Resposta de auditoria automática, apagada no fim do teste.";

await comContasDeAuditoria(async (vars) => {
  const login = async (email, senha) => {
    const r = await fetch(`${BASE}/api/auth`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify({ action: "login", email, password: senha }) });
    if (!r.ok) throw new Error(`login falhou: ${r.status}`);
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  };
  const cookie = await login(vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);
  const base = async (c = cookie) => { const r = await fetch(`${BASE}/api/candidatos`, { headers: { cookie: c } }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
  const formularios = async () => (await (await fetch(`${BASE}/api/formularios`, { headers: { cookie } })).json()).totais;
  const crm = async () => { const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } }); return (await r.json()).state; };
  const meus = (d) => (d.candidatos ?? []).filter((c) => c.email === EMAIL);

  const navegador = await chromium.launch({ args: ["--mute-audio"] });
  const erros = [];
  let antes, totaisAntes, leadsAntes;
  try {
    const b0 = await base();
    ok(b0.status === 200, `GET /api/candidatos como dono → ${b0.status}`);
    antes = b0.d.formulario?.total ?? 0;
    totaisAntes = await formularios();
    leadsAntes = (await crm()).deals.length;
    ok(b0.d.formulario?.nome === "Vaga SDR e Closer" && b0.d.formulario?.link === "/vagas", "formulário 'Vaga SDR e Closer' com link /vagas");

    // ---- anti-spam: isca e envio rápido recebem ok e não gravam ----
    for (const [nome, extra] of [["isca preenchida", { site: "http://spam", t: 20000 }], ["envio em 1 s", { site: "", t: 1000 }]]) {
      const r = await fetch(`${BASE}/api/vagas`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify({ respostas: { vaga: "SDR", nome: NOME }, ...extra }) });
      ok(r.status === 200, `${nome} → ${r.status}, sem erro que ensine o robô`);
    }
    const r403 = await fetch(`${BASE}/api/vagas`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://outro-site.com" }, body: "{}" });
    ok(r403.status === 403, `Origin de outro site → ${r403.status}`);
    ok(!meus((await base()).d).length, "nada gravado pelos envios de robô");

    // ---- a página, no celular ----
    const cel = await navegador.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 } });
    const p = await cel.newPage();
    p.on("pageerror", (e) => erros.push(e.message));
    let resposta = null;
    await p.route("**/api/vagas", async (route) => {
      const headers = { ...route.request().headers(), ...(TOKEN ? { "x-nexo-form-token": TOKEN, "x-nexo-teste-push": vars.AUDIT_DONO_EMAIL.toLowerCase() } : {}) };
      const r = await route.fetch({ headers });
      resposta = { status: r.status(), corpo: await r.json().catch(() => ({})) };
      await route.fulfill({ response: r });
    });
    await p.goto(`${BASE}/vagas?utm_source=auditoria&utm_campaign=teste-vagas`, { waitUntil: "networkidle" });
    const intro = await p.locator(".intro").innerText();
    ok(/LT ACADEMY/i.test(intro) && /Vagas de SDR e Closer/.test(intro), "intro com logo, LT ACADEMY e título");
    ok(await p.locator(".axo-logo").evaluate((i) => i.complete && i.naturalWidth > 0), "logo AXO carregada");
    ok(await p.locator("#start").evaluate((b) => { const r = b.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }), "botão de começar visível sem rolar");
    await p.screenshot({ path: `${PASTA}/1-intro-celular.png` });
    const aberta = Date.now();
    await p.click("#start");

    const atual = () => p.evaluate(() => { const q = L()[i]; return q ? { id: q.id, k: q.k, o: q.o, outro: q.outro } : null; });
    const escolher = async (texto) => { await p.locator(".opt", { hasText: texto }).first().click(); };
    const valores = { nome: NOME, email: EMAIL, cidade: "Cidade de Teste, GO", perfil: "@auditoria.axo", ticket: "maior R$ 10.000, médio R$ 3.000", remuneracao: "R$ 3.000 fixo + comissão" };
    const escolhas = { vaga: "Closer", mercado: "Menos de 6 meses", operacao: "Sim, já trabalhei", experiencia_closer: "De 1 a 2 anos", inicio: "Em até 7 dias" };
    const vistas = [];
    let recarregou = false, conferiuErro = false, conferiuMascara = false;
    for (let passo = 0; passo < 40; passo++) {
      const q = await atual();
      if (!q) break;
      vistas.push(q.id);
      if (q.k === "one") {
        await escolher(escolhas[q.id] ?? q.o[0]);
        await p.waitForFunction((id) => !L()[i] || L()[i].id !== id, q.id, { timeout: 5000 });
        continue;
      }
      if (q.k === "many") {
        if (q.outro && !conferiuErro) {
          await escolher(q.outro);
          await p.click("#next");
          ok(/Explique qual é o outro/.test(await p.locator("#e").innerText()), "'Outro' sem explicação é barrado na página");
          conferiuErro = true;
          await p.fill("#ot", "Infoproduto de teste");
        } else await escolher(q.o[0]);
        await p.click("#next");
        continue;
      }
      if (q.id === "objecao") await p.screenshot({ path: `${PASTA}/2-pergunta-simulacao.png` });
      if (q.k === "tel") {
        await p.locator("#f").pressSequentially("11900000123");
        conferiuMascara = (await p.inputValue("#f")) === "(11) 90000-0123";
        ok(conferiuMascara, `máscara de telefone: ${await p.inputValue("#f")}`);
      } else {
        if (q.k === "area" && !conferiuErro) { await p.fill("#f", "curto"); await p.click("#next"); ok(/mínimo de 20/.test(await p.locator("#e").innerText()), "texto curto é barrado na página"); }
        await p.fill("#f", valores[q.id] ?? TEXTO);
      }
      if (q.id === "cidade" && !recarregou) {
        recarregou = true;
        await p.reload({ waitUntil: "networkidle" });
        ok((await p.locator("#start").innerText()) === "Continuar candidatura", "rascunho salvo no aparelho: depois de recarregar, 'Continuar candidatura'");
        await p.click("#start");
        ok((await atual())?.id === "perfil", "e volta na pergunta onde parou");
        continue;
      }
      const ultima = await p.locator("#next").innerText();
      if (/Enviar/.test(ultima)) {
        const falta = 9000 - (Date.now() - aberta);
        if (falta > 0) await p.waitForTimeout(falta);
        await p.click("#next");
        await p.waitForSelector("text=Obrigado por responder!", { timeout: 20000 });
        break;
      }
      await p.click("#next");
    }
    ok(vistas.includes("operacao_qual") && vistas.includes("nicho"), "condicionais do mercado apareceram");
    ok(vistas.includes("calls_semana") && vistas.includes("diagnostico") && !vistas.includes("noshow"), "perguntas de Closer, sem as de SDR");
    const final = await p.locator("#app").innerText();
    ok(/Obrigado por responder!/.test(final) && /entrar em contato/.test(final), "tela final de obrigado");
    ok(await p.evaluate(() => !localStorage.getItem("nexo_vagas_v1")), "rascunho apagado depois do envio");
    await p.screenshot({ path: `${PASTA}/3-obrigado-celular.png` });
    ok(resposta?.status === 200, `POST /api/vagas → ${resposta?.status}`);
    if (TOKEN) console.log(`  push: elegíveis ${resposta?.corpo?.elegiveis}, entregues no modo de teste ${resposta?.corpo?.avisados}`);
    if (TOKEN) ok((resposta?.corpo?.elegiveis ?? 0) >= 1, `aviso iria para ${resposta?.corpo?.elegiveis} admin(s)`);

    // desktop: print da intro
    const desk = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
    const pd = await desk.newPage();
    await pd.goto(`${BASE}/vagas`, { waitUntil: "networkidle" });
    await pd.screenshot({ path: `${PASTA}/4-intro-desktop.png` });
    await pd.close();

    // ---- na base ----
    const b1 = await base();
    const eu = meus(b1.d)[0];
    ok(!!eu, "candidatura na base Candidatos");
    if (eu) {
      ok(eu.vaga === "closer" && eu.status === "Novo", `vaga ${eu.vaga}, status ${eu.status}`);
      ok(eu.whatsapp === "11900000123" && eu.cidade === "Cidade de Teste, GO", "contato e cidade gravados");
      ok(eu.respostas.length >= 18, `${eu.respostas.length} respostas guardadas`);
      ok(eu.utm.utm_campaign === "teste-vagas", "UTM guardada");
    }
    ok(b1.d.formulario.total === antes + 1, `contagem ${antes} → ${b1.d.formulario.total}`);
    ok((await crm()).deals.length === leadsAntes, "nenhum lead novo no pipeline");
    ok(JSON.stringify(await formularios()) === JSON.stringify(totaisAntes), "números de lead da aba Formulários intactos");

    // ---- na tela do CRM ----
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 1000 } });
    const [cn, cv] = cookie.split("; ").find((c) => c.startsWith("nexo_sessao="))?.split(/=(.*)/s) ?? [];
    await ctx.addCookies([{ name: cn, value: cv, url: BASE, secure: !LOCAL, httpOnly: true, sameSite: "Lax" }]);
    const t = await ctx.newPage();
    t.on("pageerror", (e) => erros.push(e.message));
    await t.goto(`${BASE}/?tela=forms`, { waitUntil: "domcontentloaded" });
    await t.waitForSelector(".formularios .g-metrics", { timeout: 40000 });
    ok(true, "?tela=forms (link do aviso) abre direto em Formulários");
    const card = t.locator('[data-formulario="Vaga SDR e Closer"]');
    ok(await card.waitFor({ timeout: 20000 }).then(() => true, () => false) && /Ativo/.test(await card.innerText()), "card 'Vaga SDR e Closer' ativo na aba");
    ok((await card.locator("code").innerText()).endsWith("/vagas"), "link /vagas no card");
    ok(new RegExp(`${antes + 1}\\s*candidatura`).test(await card.innerText()), "contagem de candidaturas no card");
    await t.screenshot({ path: `${PASTA}/5-aba-formularios.png`, fullPage: true });
    await card.getByRole("button", { name: /Ver candidatos/ }).click();
    const linha = t.locator(`[data-candidato="${eu?.id}"]`);
    await linha.waitFor({ timeout: 10000 });
    await t.getByLabel("Vaga", { exact: true }).selectOption("sdr");
    ok(!(await linha.isVisible().catch(() => false)), "filtro SDR esconde o candidato a Closer");
    await t.getByLabel("Vaga", { exact: true }).selectOption("closer");
    await t.getByLabel("Status", { exact: true }).selectOption("Novo");
    ok(await linha.isVisible(), "filtros Closer + Novo mostram o candidato");
    ok((await linha.locator("a", { hasText: "WhatsApp" }).getAttribute("href")) === "https://wa.me/5511900000123", "botão WhatsApp com o número");
    await linha.getByLabel(/Status de/).selectOption("Em análise");
    await t.waitForTimeout(1500);
    ok(meus((await base()).d)[0]?.status === "Em análise", "status trocado na tabela e gravado");
    await t.getByLabel("Status", { exact: true }).selectOption("");
    await linha.getByRole("button", { name: "Respostas" }).click();
    const dialogo = t.getByRole("dialog");
    await dialogo.waitFor();
    ok(/Gostei, mas vou pensar/.test(await dialogo.innerText()) || /O que você responde/.test(await dialogo.innerText()), "diálogo com todas as respostas");
    await dialogo.getByLabel("Observações").fill("Observação de auditoria.");
    await dialogo.getByRole("button", { name: "Gravar observações" }).click();
    await t.waitForTimeout(1500);
    ok(meus((await base()).d)[0]?.observacoes === "Observação de auditoria.", "observação gravada");
    await t.screenshot({ path: `${PASTA}/6-candidato.png` });

    // ---- permissão ----
    const sdr = await base(await login(vars.AUDIT_SDR_EMAIL, vars.AUDIT_SDR_SENHA));
    ok(sdr.status === 403 && !JSON.stringify(sdr.d).includes(EMAIL), `SDR em /api/candidatos → ${sdr.status}`);
    const gestao = await base(await login(vars.AUDIT_GESTAO_EMAIL, vars.AUDIT_GESTAO_SENHA));
    ok(gestao.status === 403 && !JSON.stringify(gestao.d).includes(EMAIL), `Gestor em /api/candidatos → ${gestao.status} (só admin)`);
  } finally {
    const d = (await base()).d;
    for (const c of meus(d)) await fetch(`${BASE}/api/candidatos?id=${encodeURIComponent(c.id)}`, { method: "DELETE", headers: { cookie, Origin: BASE } });
    const fim = (await base()).d;
    ok(!meus(fim).length, "candidato de teste apagado");
    if (antes !== undefined) ok(fim.formulario.total === antes, `contagem de volta: ${fim.formulario.total}`);
    ok(!erros.length, `console sem erro de página${erros.length ? `: ${erros.join(" | ")}` : ""}`);
    await navegador.close();
  }
}, { local: LOCAL });
if (falhas) { console.log(`\n${falhas} falha(s)`); process.exitCode = 1; } else console.log(`\ntudo certo · prints em ${PASTA}/`);
