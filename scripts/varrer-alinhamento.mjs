// Coisas fora do lugar, medidas em vez de procuradas a olho.
//
// "Olhar print por print" acha o que salta; o que corrói a sensação de
// acabamento é miúdo e repetido: o ícone dois pixels acima do texto ao lado,
// o rótulo cortado dentro da caixa, o item colado na borda. Isso o navegador
// sabe responder — e responde para TODAS as telas de uma vez.
//
//   node scripts/varrer-alinhamento.mjs
//   node scripts/varrer-alinhamento.mjs --base=https://... --largura=1440
import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const SO = arg("largura", "");
const QUEM = arg("quem", "dono");

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = { dono: "AUDIT_DONO", sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER" }[QUEM];

const TELAS = ["Visão geral", "Pipeline de vendas", "Leads", "Agenda", "Tarefas", "Compradores", "Financeiro", "Métricas", "Desempenho", "Equipe"];
const APARELHOS = [
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } } },
  { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
].filter((a) => !SO || a.nome === SO);

/**
 * A medição, dentro do navegador.
 *
 * Três perguntas, nessa ordem de gravidade:
 *  1. algum TEXTO está cortado dentro da própria caixa?
 *  2. algum ÍCONE está desalinhado do texto que ele acompanha?
 *  3. algum conteúdo encosta na borda da tela?
 */
const MEDIR = `(() => {
  const achados = [];
  const nome = (el) => {
    const c = typeof el.className === "string" ? el.className.trim().split(/\\s+/).slice(0, 2).join(".") : "";
    return el.tagName.toLowerCase() + (c ? "." + c : "");
  };
  const texto = (el) => (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 32);

  for (const el of document.querySelectorAll("main *, .sidebar *, .topbar *")) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.opacity === "0") continue;

    // 1. texto cortado: a caixa é menor do que o conteúdo e ninguém pôs
    //    reticência nem rolagem.
    const temTextoProprio = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (temTextoProprio && el.scrollWidth > el.clientWidth + 2
        && s.overflowX !== "auto" && s.overflowX !== "scroll" && s.textOverflow !== "ellipsis") {
      achados.push({ tipo: "texto cortado", el: nome(el), txt: texto(el), sobra: Math.round(el.scrollWidth - el.clientWidth) });
    }

    // 2. ícone desalinhado: svg e texto irmãos, com centros verticais
    //    distantes. Dois pixels passam; cinco a pessoa vê.
    if (el.tagName === "SVG" || el.tagName === "svg") {
      const pai = el.parentElement;
      if (!pai) continue;
      const irmao = [...pai.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())
        ? pai : [...pai.children].find((c) => c !== el && c.textContent && c.textContent.trim());
      if (!irmao || irmao === el) continue;
      const ri = irmao.getBoundingClientRect();
      if (ri.height < 4) continue;
      const desvio = Math.abs((r.top + r.height / 2) - (ri.top + ri.height / 2));
      if (desvio > 4) achados.push({ tipo: "ícone fora do eixo", el: nome(pai), txt: texto(pai), sobra: Math.round(desvio) });
    }

    // 3. colado na borda da tela.
    if (r.left < 4 && r.width > 40 && s.position !== "fixed") {
      achados.push({ tipo: "colado na borda", el: nome(el), txt: texto(el), sobra: Math.round(r.left) });
    }
  }
  // Um por tipo e por elemento: a mesma classe repetida trinta vezes numa
  // lista é um problema só.
  const vistos = new Set();
  return achados.filter((a) => {
    const k = a.tipo + "|" + a.el;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
})()`;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0;

for (const ap of APARELHOS) {
  const browser = await ap.motor.launch();
  const p = await (await browser.newContext({ ...ap.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" })).newPage();
  p.setDefaultTimeout(25_000);
  try {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 40_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars[CHAVE + "_EMAIL"]);
      await c.nth(1).fill(vars[CHAVE + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 40_000 });
    }
    console.log(`\n=== ${ap.nome} ===`);
    for (const tela of TELAS) {
      const gaveta = p.locator(".icon-btn.mobile-menu");
      if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().click(); await dormir(400); }
      const item = p.getByRole("button", { name: tela, exact: true }).first();
      if (!(await item.count())) continue;
      await item.click();
      await dormir(1800);
      const achados = await p.evaluate(MEDIR);
      total += achados.length;
      if (!achados.length) console.log(`  ${tela}: nada fora do lugar`);
      else {
        console.log(`  ${tela}: ${achados.length}`);
        for (const a of achados.slice(0, 6)) console.log(`     ${a.tipo} · ${a.el} · "${a.txt}" (${a.sobra}px)`);
      }
    }
    // O menu do avatar, que no celular ganhou itens novos.
    await p.locator(".perfil-botao").first().click().catch(() => null);
    await dormir(600);
    const noMenu = await p.evaluate(MEDIR);
    console.log(`  menu do avatar: ${noMenu.length ? noMenu.map((a) => `${a.tipo} em ${a.el}`).join("; ") : "nada fora do lugar"}`);
    total += noMenu.length;
  } catch (e) {
    console.log(`  ERRO ${e.message.slice(0, 120)}`);
  }
  await browser.close();
}
console.log(`\n${total} achado(s) no total.`);
