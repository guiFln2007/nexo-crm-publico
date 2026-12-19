// A Agenda vista por quem a usa: SDR, closer e dono.
//
// Cada papel abre uma tela diferente, e é isso que se confere aqui:
//   SDR    → escolhe o closer primeiro, e só então vê a agenda DELE
//   closer → cai direto na própria, sem escolher nada
//   dono   → vê a lista de closers com caixa de seleção
//
// As contas são criadas e apagadas pelo `com-auditoria`, que garante a
// remoção mesmo se este teste falhar no meio.
//
//   node scripts/teste-agenda-papeis.mjs --base=https://...
import { chromium, devices, webkit } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const PASTA = join("auditoria-celular", arg("rodada", "papeis"));
const LOCAL = process.argv.includes("--local");

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(PASTA, { recursive: true });

/** A duração da call no CRM — e, por tabela, o passo das pílulas. */
const DURACAO_ESPERADA = 60;
const falhas = [];
const anota = (ok, texto) => { console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto); };

await comContasDeAuditoria(async (vars) => {
  /* O closer de auditoria nasce sem nenhum horário aberto — e sem horário o
     SDR não tem o que clicar, então a parte mais importante do fluxo (clicar
     num disponível e cair no agendamento) passaria sem ser testada. Aqui ele
     abre uma faixa antes, pela mesma API que a tela usa. */
  {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);
      await c.nth(1).fill(vars.AUDIT_CLOSER_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await dormir(1500);
    const abriu = await p.evaluate(async () => {
      const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
      const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const eu = await (await fetch(`/api/agenda?de=${amanha}&ate=${amanha}`, { credentials: "same-origin" })).json();
      const r = await fetch("/api/agenda", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ acao: "disponibilidade.aplicar", memberId: eu.meuId, data: amanha, inicio: "14:00", fim: "17:00", ligar: true, repetir: false }),
      });
      return { ok: r.ok, dia: amanha };
    });
    console.log(`preparo: closer abriu 14:00–17:00 em ${abriu.dia} (${abriu.ok ? "ok" : "falhou"})`);
    await ctx.close();
    await browser.close();
  }

  /* Um lead para o SDR ter o que agendar. Ele entra pelo mesmo comando da
     tela e sai junto com as contas, no fim. */
  {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true, locale: "pt-BR" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_SDR_EMAIL);
      await c.nth(1).fill(vars.AUDIT_SDR_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await dormir(1500);
    const feito = await p.evaluate(async () => {
      const estado = await (await fetch("/api/crm?demo=0", { credentials: "same-origin", cache: "no-store" })).json();
      const r = await fetch("/api/crm?demo=0", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "lead.save",
          payload: { name: `Lead da auditoria PILULA`, phone: `1198${Math.floor(Math.random() * 9000000 + 1000000)}`, source: "Instagram", stage: "conversation" },
          revision: estado.revision,
        }),
      });
      return r.ok;
    });
    console.log(`preparo: lead para agendar (${feito ? "ok" : "falhou"})`);
    await ctx.close();
    await browser.close();
  }

  const TELAS = [
    { nome: "1920", motor: chromium, perfil: { viewport: { width: 1920, height: 947 } }, toque: false },
    { nome: "390", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, toque: true },
  ];

  for (const t of TELAS) {
    const browser = await t.motor.launch();
    for (const papel of ["sdr", "closer", "dono"]) {
      const chave = { sdr: "AUDIT_SDR", closer: "AUDIT_CLOSER", dono: "AUDIT_DONO" }[papel];
      const ctx = await browser.newContext({ ...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
      const p = await ctx.newPage();
      p.setDefaultTimeout(30_000);
      console.log(`\n${t.nome} · ${papel}`);
      try {
        await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
        if (!(await p.locator(".app").count())) {
          const c = p.locator(".boot input");
          await c.nth(0).fill(vars[chave + "_EMAIL"]);
          await c.nth(1).fill(vars[chave + "_SENHA"]);
          await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
          await p.waitForSelector(".app", { timeout: 45_000 });
        }
        await dormir(1500);
        const gaveta = p.locator(".icon-btn.mobile-menu");
        if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().click(); await dormir(400); }
        await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
        await dormir(3000);
        await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-abriu.png`) });

        const tela = await p.evaluate(() => ({
          escolha: document.querySelectorAll(".cal-escolha-card").length,
          grade: !!document.querySelector(".cal-grade"),
          caixas: document.querySelectorAll(".cal-pessoas .cal-pessoa").length,
          deQuem: document.querySelector(".cal-de-quem strong")?.textContent?.trim() ?? "",
          trocar: !!document.querySelector(".cal-trocar"),
          vista: document.querySelector('[aria-label="Visualização"]')?.value ?? "",
          cards: [...document.querySelectorAll(".cal-escolha-card")].map((c) => c.textContent.replace(/\s+/g, " ").trim().slice(0, 70)),
        }));

        if (papel === "sdr") {
          anota(tela.escolha > 0, `escolhe o closer antes da agenda (${tela.escolha} card(s))`);
          anota(tela.caixas === 0, "sem caixas de seleção de closer na coluna");
          if (tela.cards.length) console.log(`         card: "${tela.cards[0]}"`);
          if (tela.escolha > 0) {
            await p.locator(".cal-escolha-card").first().click();
            await dormir(2500);
            const depois = await p.evaluate(() => ({
              deQuem: document.querySelector(".cal-de-quem strong")?.textContent?.trim() ?? "",
              trocar: !!document.querySelector(".cal-trocar"),
              grade: !!document.querySelector(".cal-grade"),
              disponiveis: document.querySelectorAll(".cal-bloco.disponivel, .cal-bloco.livre").length,
              vista: document.querySelector('[aria-label="Visualização"]')?.value ?? "",
            }));
            anota(/^Agenda de /.test(depois.deQuem), `a barra diz "${depois.deQuem}"`);
            anota(depois.trocar, "o botão Trocar closer fica à vista");
            anota(depois.grade, `a grade do closer abriu (${depois.disponiveis} bloco(s) livre(s))`);
            if (t.toque) anota(depois.vista === "dia", `no celular abre na visão Dia (veio "${depois.vista}")`);
            await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-agenda.png`) });

            /* AS PÍLULAS. Para quem marca call, cada horário marcável é um
               botão próprio ("Marcar call 25/11 14:00"): é o que o leitor de
               tela anuncia e o que o dedo acerta. */
            const pilulas = p.locator(".cal-slot");
            let quantas = await pilulas.count();
            /* Na visão de Dia (o celular) o dia de hoje pode já ter acabado:
               às 20h não sobra horário para marcar, e isso é o certo. O teste
               então vai para o próximo dia em vez de acusar falha. */
            for (let n = 0; n < 3 && quantas === 0; n += 1) {
              await p.getByRole("button", { name: "Próximo" }).click();
              await dormir(1600);
              quantas = await pilulas.count();
            }
            anota(quantas > 0, `a faixa virou ${quantas} horário(s) marcável(is), de ${DURACAO_ESPERADA} em ${DURACAO_ESPERADA} min`);
            if (quantas) {
              const rotulos = await pilulas.evaluateAll((els) => els.slice(0, 6).map((e) => e.textContent.trim()));
              console.log(`         horários: ${rotulos.join(" · ")}`);
              // O hover tem de dizer o que o clique faz.
              if (!t.toque) {
                await pilulas.first().hover();
                await dormir(250);
                const noHover = await pilulas.first().evaluate((el) => ({
                  fundo: getComputedStyle(el).backgroundColor,
                  extra: getComputedStyle(el.querySelector("span"), "::after").content,
                }));
                anota(/Marcar/.test(noHover.extra), `o hover mostra "${(noHover.extra || "").replace(/"/g, "")}"`);
                await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-hover.png`) });
              }
            }
            const livre = p.getByRole("button", { name: /^Marcar call / }).first();
            if (await livre.count()) {
              await livre.scrollIntoViewIfNeeded();
              await dormir(300);
              const horaClicada = (await livre.textContent() || "").trim();
              /* O rótulo COMPLETO ("Marcar call 25/11 18:00"): só a hora não
                 serve, porque 18:00 existe em todos os dias da semana e o
                 teste acusaria que a pílula continua lá quando ela é de
                 outro dia. */
              const rotuloClicado = (await livre.getAttribute("aria-label")) || "";
              await livre.click({ timeout: 10_000 }).catch(() => null);
              await dormir(1500);
              /* O modal do CRM é montado fora da árvore da tela (portal), e o
                 primeiro `.modal` da página pode ser a casca vazia do
                 overlay: o que interessa é o que está VISÍVEL. */
              const modal = await p.evaluate(() => {
                const el = [...document.querySelectorAll('.cal-confirmar, [role="dialog"], .m-caixa')]
                  .find((x) => x.offsetWidth > 0 && x.offsetHeight > 0);
                return el ? el.innerText.replace(/\s+/g, " ").trim() : "";
              });
              anota(/Confirmar call/i.test(modal), `clicar em ${horaClicada} abre o cartão de confirmação ("${modal.replace(/\s+/g, " ").slice(0, 46)}")`);
              anota(modal.includes(horaClicada), `o cartão já vem com ${horaClicada}`);
              anota(!/buscando os hor|Selecione um lead/i.test(modal), "sem a grade de horários antiga dentro do cartão");
              await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-agendar.png`) });

              /* O fluxo inteiro: escolher o lead, salvar, e ver a pílula
                 daquele horário virar "Ocupado". Sem esta parte o teste
                 provaria que o cartão abre, não que a call acontece. */
              // A busca de lead do cartão novo: digita, escolhe, confirma.
              const candidatos = p.locator(".cal-lead-lista > button:not(.cal-lead-novo)");
              const quantasOpcoes = await candidatos.count();
              if (quantasOpcoes > 0) {
                const nomeLead = (await candidatos.first().locator("b").textContent() || "").trim();
                await candidatos.first().click();
                await dormir(400);
                const escolhido = await p.locator(".cal-lead-escolhido b").textContent().catch(() => "");
                anota((escolhido || "").trim() === nomeLead, `o lead escolhido aparece no cartão ("${escolhido}")`);
                await p.locator(".cal-confirmar").getByRole("button", { name: /^Agendar call$/ }).click();
                /* Espera a grade se redesenhar em vez de dormir um tanto: o
                   teste chegou a falhar por meio segundo de diferença. */
                for (let i = 0; i < 20; i += 1) {
                  await dormir(500);
                  const sumiu = await p.evaluate((rotulo) =>
                    ![...document.querySelectorAll(".cal-slot")].some((e) => e.getAttribute("aria-label") === rotulo), rotuloClicado);
                  if (sumiu) break;
                }
                const recado = await p.locator(".toast, .cal-confirmar-erro").first().innerText().catch(() => "");
                if (recado) console.log(`         aviso depois de agendar: "${recado.replace(/\s+/g, " ").slice(0, 100)}"`);
                /* Separa "não gravou" de "não atualizou a tela": se depois
                   de recarregar a call aparece, o problema é de atualização. */
                const antesDeRecarregar = await p.evaluate((rotulo) => ({
                  aindaTem: [...document.querySelectorAll(".cal-slot")].some((e) => e.getAttribute("aria-label") === rotulo),
                  ocupados: document.querySelectorAll(".cal-bloco.ocupado, .cal-call").length,
                }), rotuloClicado);
                if (antesDeRecarregar.aindaTem) {
                  await p.reload({ waitUntil: "domcontentloaded" });
                  await p.waitForSelector(".app", { timeout: 40_000 });
                  await dormir(3500);
                  const gaveta2 = p.locator(".icon-btn.mobile-menu");
                  if (await gaveta2.count() && await gaveta2.first().isVisible()) { await gaveta2.first().click(); await dormir(400); }
                  const item2 = p.getByRole("button", { name: "Agenda", exact: true }).first();
                  if (await item2.count()) { await item2.click(); await dormir(3000); }
                  const recarregado = await p.evaluate((rotulo) => ({
                    aindaTem: [...document.querySelectorAll(".cal-slot")].some((e) => e.getAttribute("aria-label") === rotulo),
                    ocupados: document.querySelectorAll(".cal-bloco.ocupado, .cal-call").length,
                  }), rotuloClicado);
                  console.log(`         depois de recarregar: pílula ainda lá? ${recarregado.aindaTem} · ocupados ${recarregado.ocupados}`);
                }
                const depoisDeMarcar = await p.evaluate((rotulo) => ({
                  aindaTem: [...document.querySelectorAll(".cal-slot")].some((e) => e.getAttribute("aria-label") === rotulo),
                  ocupados: document.querySelectorAll(".cal-bloco.ocupado, .cal-call").length,
                }), rotuloClicado);
                anota(!depoisDeMarcar.aindaTem, `${horaClicada} saiu da lista de horários marcáveis depois de marcada`);
                anota(depoisDeMarcar.ocupados > 0, `o horário aparece ocupado na grade (${depoisDeMarcar.ocupados})`);
                await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-marcada.png`) });
              } else console.log("         (nenhum lead disponível para marcar: o fluxo parou no cartão)");
            } else console.log("         (o closer de teste não tem horário livre: nada para clicar)");
          }
        }
        /* A coluna da esquerda não existe no celular: ela ocuparia a tela
           inteira, e lá a grade é o que importa. Então a conferência dela
           vale só onde ela aparece. */
        const temLateral = !t.toque;
        if (papel === "closer") {
          anota(tela.escolha === 0 && tela.grade, "cai direto na própria agenda, sem escolher");
          if (temLateral) anota(tela.caixas === 1, `a coluna mostra "Minha agenda" (${tela.caixas})`);
        }
        if (papel === "dono") {
          anota(tela.escolha === 0 && tela.grade, "abre a grade direto, sem escolher");
          if (temLateral) anota(tela.caixas >= 1, `mantém as caixas de seleção por closer (${tela.caixas})`);
        }
      } catch (e) {
        anota(false, `${papel} em ${t.nome}: ERRO ${e.message.slice(0, 120)}`);
        await p.screenshot({ path: join(PASTA, `${t.nome}-${papel}-erro.png`) }).catch(() => null);
      }
      await ctx.close();
    }
    await browser.close();
  }
}, { local: LOCAL });

console.log("");
if (!falhas.length) console.log(`cada papel abre a Agenda do jeito dele. Prints em ${PASTA}`);
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
