// Cadastro de lead sem trava (15/12): o SDR no celular cadastra só com o
// Instagram e um e-mail sem "@", e o card nasce com o @ no nome.
//
//   node scripts/teste-lead-livre.mjs --base=https://...
import { devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, p) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : p; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const LOCAL = BASE.includes("127.0.0.1");
const PASTA = join("auditoria-celular", "lead-livre");
mkdirSync(PASTA, { recursive: true });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const IG = `Lead da auditoria livre ${Date.now().toString(36)}`;
const EMAIL = `emailsemarroba${IG.slice(-6)}`;

await comContasDeAuditoria(async (vars) => {
  const browser = await webkit.launch();
  let falhou = false;
  try {
    const ctx = await browser.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(25_000);
    const erros = [];
    p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)));
    p.on("response", async (r) => { if (r.request().method() === "POST" && r.url().includes("/api/crm") && r.status() >= 400) { console.log("pedido:", (r.request().postData() || "").slice(0, 600)); console.log("servidor recusou:", r.status(), (await r.text().catch(() => "")).slice(0, 200)); } });
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_SDR_EMAIL);
      await c.nth(1).fill(vars.AUDIT_SDR_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await p.evaluate(() => { try { localStorage.setItem("nexo-convite-push-nao", "2"); localStorage.setItem("nexo-ativacao-vista", new Date().toISOString()); } catch {} });
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(".app", { timeout: 45_000 });
    await dormir(1500);
    await p.evaluate(() => { window.location.hash = "leads"; }); await dormir(1500);
    await p.locator(".fab").first().tap();
    await dormir(600);
    const novo = p.getByRole("menuitem", { name: /lead/i });
    if (!(await p.locator('input[name="instagram"]').count())) await novo.first().tap();
    await p.waitForSelector('input[name="instagram"]');
    await p.locator('input[name="instagram"]').fill(IG);
    await p.locator('input[name="email"]').fill(EMAIL);
    await p.screenshot({ path: join(PASTA, "formulario.png") });
    await p.locator('.modal button[type="submit"], form button[type="submit"]').last().tap();
    await dormir(2500);
    const aberto = await p.locator('input[name="instagram"]').count();
    const aviso = await p.locator(".form-error").allTextContents().catch(() => []);
    await p.screenshot({ path: join(PASTA, "depois.png") });
    const r = await p.evaluate(async () => (await fetch("/api/crm")).json());
    const est = r.state || r;
    const achou = (est.contacts || []).filter((x) => (x.instagram || "") === IG);
    console.log("formulário ainda aberto:", !!aberto, "| aviso:", aviso.join(" ").trim() || "nenhum");
    console.log("contatos criados:", achou.map((x) => `${x.name} | ${x.email}`));
    if (aberto || !achou.some((x) => x.name === IG && x.email === EMAIL)) { falhou = true; console.log("NÃO CADASTROU"); }
    else console.log("CADASTROU: card com o @ no nome e o e-mail do jeito que foi escrito");
    console.log("erros na página:", erros.length ? erros : "nenhum");
    await ctx.close();
  } finally { await browser.close(); }
  process.exitCode = falhou ? 1 : 0;
}, { local: LOCAL });
