// Um vídeo curto do menu lateral abrindo no celular.
//
// Print não mostra movimento: o que se quer ver aqui é a gaveta deslizando,
// o fundo escurecendo e o indicador do item ativo. O Playwright grava o vídeo
// da aba inteira enquanto o roteiro acontece.
//
//   node scripts/video-menu.mjs [--base=https://...]
import { webkit, devices } from "playwright";
import { readFileSync, renameSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const BASE = (process.argv.find((a) => a.startsWith("--base=")) || "--base=https://127.0.0.1:5173").slice(7).replace(/\/$/, "");
const PASTA = join("auditoria-celular", "video");
const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
mkdirSync(PASTA, { recursive: true });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await webkit.launch();
const ctx = await browser.newContext({
  ...devices["iPhone 13"], viewport: { width: 390, height: 844 },
  ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  recordVideo: { dir: PASTA, size: { width: 390, height: 844 } },
});
const p = await ctx.newPage();
p.setDefaultTimeout(30_000);
await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await p.waitForSelector(".boot input, .app", { timeout: 40_000 });
if (!(await p.locator(".app").count())) {
  const c = p.locator(".boot input");
  await c.nth(0).fill(vars.AUDIT_DONO_EMAIL);
  await c.nth(1).fill(vars.AUDIT_DONO_SENHA);
  await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
  await p.waitForSelector(".app", { timeout: 40_000 });
}
await dormir(2500);

// O roteiro: abre o menu, troca de tela, abre de novo, fecha arrastando.
for (const tela of ["Pipeline de vendas", "Agenda", "Visão geral"]) {
  await p.locator(".icon-btn.mobile-menu").first().click();
  await dormir(1100);
  await p.getByRole("button", { name: tela, exact: true }).first().click();
  await dormir(1800);
}
await p.locator(".icon-btn.mobile-menu").first().click();
await dormir(1000);
// Fecha arrastando para a esquerda.
await p.touchscreen.tap(200, 400).catch(() => null);
await p.locator(".sidebar").dispatchEvent("touchstart", {touches: [{clientX: 200, clientY: 400}]}).catch(() => null);
await dormir(300);
await p.locator(".sidebar").dispatchEvent("touchend", {changedTouches: [{clientX: 80, clientY: 405}]}).catch(() => null);
await dormir(1200);

await ctx.close();
await browser.close();
const arquivos = readdirSync(PASTA).filter((f) => f.endsWith(".webm"));
const ultimo = arquivos.sort().pop();
if (ultimo) {
  renameSync(join(PASTA, ultimo), join(PASTA, "menu-celular.webm"));
  console.log(`vídeo em ${join(PASTA, "menu-celular.webm")}`);
} else console.log("nenhum vídeo gravado");
