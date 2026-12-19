// Prints de cada tela, nas duas larguras, ANTES do deploy.
//
// Roda contra o CRM LOCAL (`npm start -- --local-protocol https`), com o banco
// fictício: é o único jeito de fotografar a identidade nova sem publicar
// primeiro, e as 24 pessoas de exemplo enchem a tela melhor do que a operação
// real — num print o que importa é a cor, a fonte e o espaço.
//
// HTTPS não é capricho: o cookie de sessão é `Secure`, e o WebKit descarta
// cookie `Secure` vindo de `http`, até em 127.0.0.1. Sem isso o login responde
// 200 e a tela seguinte volta 401, com cara de senha errada.
//
//   npm start -- --local-protocol https      (noutro terminal)
//   node scripts/prints-axo.mjs
//   node scripts/prints-axo.mjs --so=390
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const SO = arg("so", "");
const PASTA = arg("pasta", "auditoria-celular/axo");

/* `tela` é o hash que o CRM lê DEPOIS de estar de pé — passar na URL de
   entrada não funciona, porque o app escreve o hash, não o lê. */
const TELAS = [
  { id: "login", rotulo: "Login", semLogin: true },
  { id: "dashboard", rotulo: "Visão geral" },
  { id: "pipeline", rotulo: "Quadro (pipeline)" },
  { id: "leads", rotulo: "Leads" },
  { id: "agenda", rotulo: "Agenda" },
  { id: "metricas", rotulo: "Métricas" },
  { id: "team", rotulo: "Equipe" },
  { id: "forms", rotulo: "Formulários" },
  { id: "admin", rotulo: "Administração" },
];

const LARGURAS = [
  { nome: "390", largura: 390, altura: 844, motor: webkit, celular: true },
  { nome: "1440", largura: 1440, altura: 900, motor: chromium, celular: false },
];

/* Entra pela conta de AUDITORIA, e não pelo botão de um clique: ele depende
   da conta `dev@nexo.local` existir no banco desta pasta, e a worktree tem o
   `.wrangler/state` dela. A conta de auditoria nasce e morre dentro do
   script, que é o padrão de todo teste deste projeto. */
async function entrar(p, vars) {
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot, .app", { timeout: 30_000 });
  if (await p.locator(".app").count()) return;
  await p.fill("#login-email", vars.AUDIT_DONO_EMAIL);
  await p.fill("#login-senha", vars.AUDIT_DONO_SENHA);
  await p.getByRole("button", { name: /Entrar/i }).first().click();
  await p.waitForSelector(".app", { timeout: 30_000 });
}

async function irPara(p, id) {
  await p.evaluate((t) => {
    window.location.hash = t;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, id);
  await p.waitForTimeout(1400);
}

let VARS = {};

async function main() {
  await mkdir(PASTA, { recursive: true });
  const feitos = [];

  for (const faixa of LARGURAS) {
    if (SO && SO !== faixa.nome) continue;
    const browser = await faixa.motor.launch();
    const ctx = await browser.newContext({
      viewport: { width: faixa.largura, height: faixa.altura },
      deviceScaleFactor: 2,
      ignoreHTTPSErrors: true,   // o certificado local é auto-assinado
      isMobile: faixa.celular,
      hasTouch: faixa.celular,
      colorScheme: "dark",
    });
    const p = await ctx.newPage();
    const errosDeConsole = [];
    p.on("console", (m) => { if (m.type() === "error") errosDeConsole.push(m.text().slice(0, 160)); });

    // O login primeiro, que é a única tela fotografada deslogado.
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot, .app", { timeout: 30_000 });
    await p.waitForTimeout(900);
    let arquivo = `${PASTA}/login-${faixa.nome}.png`;
    await p.screenshot({ path: arquivo });
    feitos.push(arquivo);
    console.log(`  ${faixa.nome.padEnd(5)} login`);

    await entrar(p, VARS);
    for (const t of TELAS) {
      if (t.semLogin) continue;
      await irPara(p, t.id);
      arquivo = `${PASTA}/${t.id}-${faixa.nome}.png`;
      await p.screenshot({ path: arquivo });
      feitos.push(arquivo);
      console.log(`  ${faixa.nome.padEnd(5)} ${t.rotulo}`);
    }

    // A ficha do lead é um painel sobre o quadro, e é onde mais texto se
    // encontra — vale um print próprio.
    await irPara(p, "pipeline");
    const card = p.locator(".kanban .card, .kanban-card, [data-lead]").first();
    if (await card.count()) {
      await card.click({ timeout: 5000 }).catch(() => {});
      await p.waitForTimeout(1200);
      arquivo = `${PASTA}/lead-${faixa.nome}.png`;
      await p.screenshot({ path: arquivo });
      feitos.push(arquivo);
      console.log(`  ${faixa.nome.padEnd(5)} Ficha do lead`);
    }

    if (errosDeConsole.length) {
      console.log(`  ! ${faixa.nome}: ${errosDeConsole.length} erro(s) de console`);
      for (const e of [...new Set(errosDeConsole)].slice(0, 5)) console.log(`      ${e}`);
    } else {
      console.log(`  ✔ ${faixa.nome}: console limpo`);
    }
    await browser.close();
  }

  // Folha de contato, para olhar tudo de uma vez.
  const html = `<!doctype html><meta charset="utf-8"><title>AXO no Nexo CRM</title>
<style>body{background:#000;color:#f2f3f5;font:14px Inter,system-ui;margin:0;padding:28px}
h1{font-weight:700;letter-spacing:-.02em}h2{font-size:13px;color:#a3a8b3;margin:26px 0 10px;font-weight:500}
.g{display:flex;gap:18px;flex-wrap:wrap}figure{margin:0}img{border:1px solid rgba(255,255,255,.12);border-radius:10px;display:block}
figcaption{font-size:11px;color:#868b96;margin-top:6px}</style>
<h1>Nexo CRM · identidade AXO</h1>
${feitos.map((f) => `<figure><img src="${f.split("/").pop()}" style="height:${f.includes("-390") ? 520 : 300}px"><figcaption>${f.split("/").pop()}</figcaption></figure>`).join("")}`;
  await writeFile(`${PASTA}/index.html`, `<div class="g">${html}</div>`, "utf8");
  console.log(`\n${feitos.length} prints em ${PASTA}/ (abra index.html)`);
}

await comContasDeAuditoria(async (vars) => { VARS = vars; await main(); }, { local: false });
