// O quadrinho clicado é o horário gravado?
//
// Em 24/11 o closer clicou perto de seg 02:30 e o CRM removeu 11:30–12:00 —
// um horário que nem estava na tela. O banco mostrou treze exceções gravadas
// em vinte segundos, em blocos seguidos: o rastro de um gesto só virando
// muitas gravações.
//
// Este teste compara, para cada clique, o `aria-label` do bloco (que diz a
// hora dele) com o corpo que o navegador manda para `/api/agenda`. Qualquer
// diferença é o bug.
//
// NADA É GRAVADO: o POST é interceptado e respondido aqui mesmo. Por isso dá
// para rodar contra produção sem mexer na agenda de ninguém.
//
//   node scripts/teste-clique-agenda.mjs
//   node scripts/teste-clique-agenda.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const QUEM = arg("quem", "closer");

const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = { dono: "AUDIT_DONO", closer: "AUDIT_CLOSER" }[QUEM];

const SO = arg("so", "");
const TELAS = [
  { nome: "1920", motor: chromium, perfil: { viewport: { width: 1920, height: 1080 } }, toque: false },
  { nome: "1440", motor: chromium, perfil: { viewport: { width: 1440, height: 900 } }, toque: false },
  { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, toque: true },
].filter((x) => !SO || x.nome.includes(SO));
const VISTAS = ["Semana", "Dia"];
const AMOSTRA = process.argv.includes("--amostra");
const ROLAGENS = AMOSTRA ? [240, 820] : [0, 240, 459, 820, 1240];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
let testes = 0;

for (const t of TELAS) {
  const browser = await t.motor.launch();
  const ctx = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(25_000);

  /* O POST morre aqui. O GET continua, senão a grade não carrega — e uma
     grade vazia não testa clique nenhum. */
  /* Quem CONTA é o ouvinte de requisição: ele vê tudo o que sai, interceptado
     ou não. O `route` só impede a escrita — e no WebKit o casamento por glob
     deixou passar, o que fez o teste anterior relatar "0 gravações" enquanto
     o POST ia direto para o banco. Contar e bloquear em lugares diferentes
     evita que uma falha de intercepção vire um resultado falso. */
  const enviados = [];
  p.on("request", (req) => {
    if (req.method() !== "POST") return;
    try {
      const u = new URL(req.url());
      if (u.pathname !== "/api/agenda") return;
    } catch { return; }
    try { enviados.push(JSON.parse(req.postData() || "{}")); } catch { enviados.push({ erro: "corpo ilegível" }); }
  });
  await p.route((url) => url.pathname === "/api/agenda", async (rota) => {
    if (rota.request().method() !== "POST") return rota.continue();
    await rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  try {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 40_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars[CHAVE + "_EMAIL"]);
      await campos.nth(1).fill(vars[CHAVE + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 40_000 });
    }
    const gaveta = p.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().click(); await dormir(450); }
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await p.waitForSelector(".cal-grade", { timeout: 25_000 });
    await dormir(2000);

    for (const vista of VISTAS) {
      // A visão virou um seletor, como num calendário.
      await p.getByLabel("Visualização").selectOption(vista === "Semana" ? "semana" : "dia");
      await dormir(1300);
      for (const rolagem of ROLAGENS) {
        await p.locator(".cal-grade").evaluate((el, y) => { el.scrollTop = y; }, rolagem);
        await dormir(500);

        /* Vários pontos por rolagem: coluna da esquerda, do meio e da
           direita, em seis alturas. Um ponto só por configuração não pega
           erro que depende de QUAL coluna ou de quão longe da borda. */
        for (const fx of (AMOSTRA ? [0.5] : [0.2, 0.5, 0.85])) {
          for (const fy of (AMOSTRA ? [0.25, 0.6] : [0.15, 0.3, 0.45, 0.6, 0.75, 0.9])) {
            const alvo = await p.evaluate(({fx, fy}) => {
              const grade = document.querySelector(".cal-grade");
              const r = grade.getBoundingClientRect();
              const x = Math.round(r.left + 54 + (r.width - 64) * fx);
              const y = Math.round(r.top + 54 + (r.height - 64) * fy);
              const el = document.elementFromPoint(x, y);
              const bloco = el && el.closest(".cal-bloco");
              if (!bloco) return null;
              // De que dia é a coluna deste bloco, pelo cabeçalho dela.
              const coluna = bloco.closest(".cal-coluna");
              const cabeca = coluna?.querySelector(".cal-cabeca-dia");
              return {
                x, y,
                rotulo: bloco.getAttribute("aria-label") || "",
                dia: cabeca ? cabeca.textContent.replace(/\s+/g, " ").trim() : "",
              };
            }, {fx, fy});
            if (!alvo || !alvo.rotulo) continue;

            const antes = enviados.length;
            if (t.toque) await p.touchscreen.tap(alvo.x, alvo.y);
            else {
              await p.mouse.move(alvo.x, alvo.y);
              await dormir(80);
              await p.mouse.down();
              await dormir(70);
              await p.mouse.up();
            }
            await dormir(420);
            testes += 1;

            /* Desde 24/11 o clique não grava: abre a confirmação. O texto
               dela é conferido contra o quadrinho ANTES de confirmar — é
               exatamente a leitura que o closer faz. */
            const pop = p.locator(".cal-cartao");
            if (!(await pop.count())) {
              falhas.push(`${t.nome} ${vista} scroll ${rolagem} ponto(${fx},${fy}): o clique em ${alvo.rotulo} não abriu a confirmação`);
              continue;
            }
            /* A hora mora num `select` dentro do cartão, e o texto dele são
               todas as opções: o que vale é o valor escolhido, em minutos. */
            const minutosEscolhidos = await pop.locator(".cal-pilulas select").first()
              .inputValue().then(Number).catch(() => NaN);
            const textoPop = Number.isFinite(minutosEscolhidos)
              ? `${String(Math.floor(minutosEscolhidos / 60)).padStart(2, "0")}:${String(minutosEscolhidos % 60).padStart(2, "0")}`
              : (await pop.innerText()).replace(/\s+/g, " ");
            /* No aparelho o dedo toca; `click()` do Playwright é mouse, e
               mouse num aparelho de toque testa um caminho que não existe. */
            const botao = pop.getByRole("button", {name: /Salvar|Remover/}).first();
            if (t.toque) {
              const c = await botao.boundingBox();
              if (c) await p.touchscreen.tap(Math.round(c.x + c.width / 2), Math.round(c.y + c.height / 2));
            } else await botao.click();
            await dormir(650);

            const novos = enviados.slice(antes);
            const casado = /(\d{2}:\d{2}) de (\d{2}\/\d{2})/.exec(alvo.rotulo);
            const horaEsperada = casado ? casado[1] : "?";
            const diaEsperado = casado ? casado[2] : "?";
            const caso = `${t.nome} ${vista} scroll ${rolagem} ponto(${fx},${fy})`;
            if (!textoPop.includes(horaEsperada)) {
              falhas.push(`${caso}: cliquei em ${horaEsperada} e a confirmação dizia "${textoPop.slice(0, 70)}"`);
            }
            if (novos.length !== 1) {
              falhas.push(`${caso}: uma confirmação virou ${novos.length} gravação(ões) — ${novos.map((n) => `${n.data} ${n.inicio}-${n.fim}`).join(", ") || "nenhuma"} [clicou em ${alvo.rotulo}]`);
            } else {
              const n = novos[0];
              const diaEnviado = n.data ? `${n.data.slice(8, 10)}/${n.data.slice(5, 7)}` : "?";
              if (n.inicio !== horaEsperada || diaEnviado !== diaEsperado) {
                falhas.push(`${caso}: cliquei em ${diaEsperado} ${horaEsperada} e o CRM mandou ${diaEnviado} ${n.inicio}-${n.fim}`);
              }
            }
          }
        }
      }
    }
  } catch (e) {
    falhas.push(`${t.nome}: ERRO ${e.message.slice(0, 160)}`);
  }
  await browser.close();
}

console.log(`${testes} clique(s) conferido(s) em ${BASE}`);
if (!falhas.length) console.log("todos gravaram o horário do quadrinho clicado.");
else {
  console.log(`${falhas.length} divergência(s):`);
  for (const f of falhas) console.log(`  ${f}`);
}
process.exit(falhas.length ? 1 : 0);
