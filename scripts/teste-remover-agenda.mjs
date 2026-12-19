// Clicar em cima de um horário JÁ liberado remove — e diz isso.
//
// O closer reclamou do contrário: o fantasma tracejado "+ 14:30" aparecia em
// cima do verde, como se o clique fosse ADICIONAR. Aqui a conferência é a que
// ele faria com o olho: passar o mouse e clicar no começo, no meio e na ponta
// de uma faixa verde, e ler o que a tela responde.
//
//   node scripts/teste-remover-agenda.mjs --so=1440
import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const SO = arg("so", "");
const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const TELAS = [
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, toque: false },
  { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, toque: true },
].filter((t) => !SO || t.nome.includes(SO));

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
let casos = 0;

for (const t of TELAS) {
  const browser = await t.motor.launch();
  const ctx = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(25_000);
  const enviados = [];
  p.on("request", (r) => {
    if (r.method() !== "POST") return;
    try { if (new URL(r.url()).pathname !== "/api/agenda") return; } catch { return; }
    try { enviados.push(JSON.parse(r.postData() || "{}")); } catch { /* ignora */ }
  });
  await p.route((u) => u.pathname === "/api/agenda", async (rota) => {
    if (rota.request().method() !== "POST") return rota.continue();
    await rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  try {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 40_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);
      await c.nth(1).fill(vars.AUDIT_CLOSER_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 40_000 });
    }
    const g = p.locator(".icon-btn.mobile-menu");
    if (await g.count() && await g.first().isVisible()) { await g.first().click(); await dormir(450); }
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await p.waitForSelector(".cal-grade", { timeout: 25_000 });
    await dormir(2200);
    /* No celular a Agenda abre na visão de Dia, e o dia de hoje pode não ter
       nenhum horário liberado. A semana quase sempre tem. */
    if (t.toque) {
      await p.getByLabel("Visualização").selectOption("semana");
      await dormir(1600);
    }

    // Uma faixa verde com pelo menos três blocos, para ter começo, meio e fim.
    /* Uma faixa CONTÍGUA e VISÍVEL: blocos verdes vizinhos no DOM, dentro da
       parte da grade que está na tela. Verde espalhado não tem "faixa toda"
       para oferecer, e bloco fora da janela não recebe clique nenhum. */
    const faixa = await p.evaluate(() => {
      const grade = document.querySelector(".cal-grade");
      /* Primeiro acha a faixa onde ela estiver, depois rola até ela: na tela
         de celular a janela mostra poucas horas, e exigir que a faixa já
         esteja visível deixava o teste sem caso nenhum. */
      for (const pista of document.querySelectorAll(".cal-pista")) {
        const todos = [...pista.querySelectorAll(".cal-bloco")];
        let seq = [];
        for (const b of todos) {
          if (b.classList.contains("disponivel")) seq.push(b);
          else {
            if (seq.length >= 2) break;
            seq = [];
          }
        }
        if (seq.length >= 2) {
          const alvo = seq[0].getBoundingClientRect();
          grade.scrollTop += alvo.top - grade.getBoundingClientRect().top - 60;
          return seq;
        }
      }
      return null;
    }).then(async (achou) => {
      if (!achou) return null;
      // Depois da rolagem, as coordenadas mudaram: mede de novo.
      await dormir(400);
      return p.evaluate(() => {
        const grade = document.querySelector(".cal-grade").getBoundingClientRect();
        const out = [];
        for (const pista of document.querySelectorAll(".cal-pista")) {
          const todos = [...pista.querySelectorAll(".cal-bloco")];
          let seq = [];
          for (const b of todos) {
            if (b.classList.contains("disponivel")) seq.push(b);
            else { if (seq.length >= 2) break; seq = []; }
          }
          if (seq.length >= 2) {
            for (const b of seq) {
              const r = b.getBoundingClientRect();
              if (r.top < grade.top + 56 || r.bottom > grade.bottom - 4) continue;
              out.push({ rotulo: b.getAttribute("aria-label") || "", hora: b.getAttribute("data-hora") || "",
                x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
            }
            if (out.length >= 2) return out;
          }
        }
        return out.length >= 2 ? out : null;
      });
    });
    if (!faixa) { falhas.push(`${t.nome}: não achei faixa verde contígua para testar`); await browser.close(); continue; }

    for (const [rotulo, alvo] of [["começo", faixa[0]], ["meio", faixa[Math.floor(faixa.length / 2)]], ["ponta", faixa[faixa.length - 1]]]) {
      casos += 1;
      if (!t.toque) {
        await p.mouse.move(alvo.x, alvo.y);
        await dormir(300);
        // O "+" não pode aparecer em cima do verde.
        const depois = await p.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y)?.closest(".cal-bloco");
          if (!el) return "";
          return getComputedStyle(el, "::after").content || "";
        }, alvo);
        if (depois.includes("+")) falhas.push(`${t.nome} ${rotulo}: hover no verde mostra "${depois}"`);
        if (!depois.includes("−") && !depois.includes("Remover")) {
          falhas.push(`${t.nome} ${rotulo}: hover no verde não oferece remover (mostra "${depois}")`);
        }
        await p.mouse.down(); await dormir(60); await p.mouse.up();
      } else await p.touchscreen.tap(alvo.x, alvo.y);
      await dormir(700);

      const pop = p.locator(".cal-cartao");
      if (!(await pop.count())) { falhas.push(`${t.nome} ${rotulo}: clique no verde não abriu a confirmação`); continue; }
      const texto = (await pop.innerText()).replace(/\s+/g, " ");
      if (!/Disponível para call/.test(texto)) falhas.push(`${t.nome} ${rotulo}: o cartão não é o do horário disponível — "${texto.slice(0, 60)}"`);
      if (!texto.includes(alvo.hora)) falhas.push(`${t.nome} ${rotulo}: cliquei em ${alvo.hora} e a confirmação diz "${texto.slice(0, 60)}"`);
      const botoes = await pop.locator("button").allInnerTexts();
      const temFaixa = botoes.some((b) => /faixa toda/i.test(b));
      if (!botoes.some((b) => /^Remover/.test(b.trim()))) falhas.push(`${t.nome} ${rotulo}: o cartão não oferece remover (${botoes.join(" / ")})`);
      if (faixa.length > 1 && !temFaixa) falhas.push(`${t.nome} ${rotulo}: faltou a opção de remover a faixa toda (${botoes.join(" / ")})`);
      console.log(`  ${t.nome} ${rotulo} (${alvo.hora}): "${texto.slice(0, 54)}" · opções: ${botoes.join(" / ")}`);
      // O cartão fecha no X, como num calendário.
      await pop.getByRole("button", { name: "Fechar" }).click();
      await dormir(400);
    }
  } catch (e) {
    falhas.push(`${t.nome}: ERRO ${e.message.slice(0, 140)}`);
  }
  await browser.close();
}

console.log(`\n${casos} caso(s) conferido(s).`);
if (!falhas.length) console.log("clicar no verde remove, e o '+' só aparece em quadrinho livre.");
else for (const f of falhas) console.log(`FALHOU ${f}`);
process.exit(falhas.length ? 1 : 0);
