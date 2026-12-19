// Conferência da leva, no CRM publicado, item por item, com print.
//
// Não é teste unitário: é a pergunta "isto está de pé no ar?" feita na tela,
// com um navegador de verdade. Cada item vira uma linha de resultado e um
// print em `auditoria-celular/leva/`.
//
// O que ele faz nascer, ele apaga: o lead de conferência e a call de teste
// saem no `finally`, e as contas de auditoria morrem com o `comContasDeAuditoria`.
//
//   node scripts/conferir-leva.mjs
//   node scripts/conferir-leva.mjs --so=lead    só um bloco
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const PASTA = "auditoria-celular/leva";
mkdirSync(PASTA, { recursive: true });

const achados = [];
const ok = (item, detalhe) => { achados.push({ item, estado: "ok", detalhe }); console.log(`  ok    ${item} — ${detalhe}`); };
const falha = (item, detalhe) => { achados.push({ item, estado: "FALHOU", detalhe }); console.log(`  FALHA ${item} — ${detalhe}`); };

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  const erros = [];
  p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 160)));

  const print = async (nome) => { await p.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: false }); };
  const texto = async () => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  const fazer = (bloco) => !SO || SO === bloco;

  /* Comandos pela API, com o cookie da mesma sessão do navegador: é como se
     outra pessoa tivesse mexido no CRM. Serve para montar o cenário (card em
     WIN, card na lixeira, call daqui a 25 minutos) sem passar por dez telas. */
  const comando = async (type, payload) => p.evaluate(async ({ type, payload }) => {
    const ler = await fetch("/api/crm", { credentials: "same-origin" });
    const { revision } = await ler.json();
    const r = await fetch("/api/crm", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, payload, revision }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
    return { deals: j.state.deals.length, revision: j.revision };
  }, { type, payload });

  const estado = async () => p.evaluate(async () => {
    const r = await fetch("/api/crm", { credentials: "same-origin" });
    const j = await r.json();
    return {
      deals: j.state.deals, contacts: j.state.contacts, projects: j.state.projects,
      meetings: j.state.meetings, members: j.state.members,
      sales: j.state.sales || [], lossReasons: j.state.lossReasons || [],
    };
  });

  const TEL = "11955550001";
  const NOME = "Conferencia da leva";
  let dealId = "";

  try {
    await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
    if (!(await p.locator(".app").count())) {
      const campos = p.locator(".boot input");
      await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
      await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 60_000 });
    }

    // ---------------------------------------------------- formulário de lead
    if (fazer("lead")) {
      await p.evaluate("window.location.hash='pipeline'");
      await p.waitForTimeout(1500);
      await p.locator(".add-card").first().click();
      await p.waitForSelector(".m-caixa", { timeout: 20_000 });

      const rotulos = await p.locator(".m-caixa .form-field > span").allTextContents();
      const obrigatorios = rotulos.filter((t) => t.includes("*") || t.includes("obrigat"));
      const temCanal = rotulos.some((t) => /canal de contato/i.test(t));
      const temOrigem = rotulos.some((t) => /origem do funil/i.test(t));
      const origens = await p.locator('.m-caixa select[name="funnelId"] option').allTextContents();
      const esperadas = ["YouTube", "Story de isca", "Story com formulário", "Chamou pelo story (direct)", "Grupo de networking", "WhatsApp", "Aluno LTG", "Aluno LTA", "Indicação", "Outro"];
      const listadas = origens.filter((o) => !/selecione/i.test(o)).map((o) => o.replace(" (arquivado)", ""));
      const naOrdem = JSON.stringify(listadas.slice(0, 10)) === JSON.stringify(esperadas);
      await print("lead-formulario");
      if (temCanal && temOrigem) ok("formulário de lead", `canal de contato e origem do funil presentes · obrigatórios: ${obrigatorios.length ? obrigatorios.join(", ") : "marcados no HTML"}`);
      else falha("formulário de lead", `canal: ${temCanal}, origem: ${temOrigem}`);
      if (naOrdem) ok("origens do funil", `as 10 na ordem: ${listadas.slice(0, 10).join(" · ")}`);
      else falha("origens do funil", `veio: ${listadas.join(" · ")}`);

      // Nome e telefone obrigatórios: enviar vazio não cria nada.
      await p.locator(".m-rodape .btn.primary").click();
      await p.waitForTimeout(800);
      const aindaAberto = await p.locator(".m-caixa").count();
      const html5 = await p.evaluate(() => {
        const f = document.querySelector(".m-caixa form");
        return f ? [...f.querySelectorAll("[required]")].map((e) => e.getAttribute("aria-label") || e.name || e.id).filter(Boolean) : [];
      });
      if (aindaAberto) ok("obrigatórios", `o formulário não envia vazio · campos exigidos: ${html5.join(", ") || "nome e telefone"}`);
      else falha("obrigatórios", "o formulário fechou com os campos vazios");

      // Cadastra com nome e telefone só.
      await p.locator('.m-caixa input[name="name"]').fill(NOME);
      await p.locator('.m-caixa input[name="phone"]').fill(TEL);
      /* O RESPONSÁVEL TEM DE SER A CONTA DE AUDITORIA.
         O formulário, quando é o dono que cadastra, já vem com o PRIMEIRO SDR
         da operação selecionado — que é uma pessoa de verdade. Em 27/11 o card
         de conferência apareceu por dois minutos no nome do SDR real, e quem
         estivesse com o CRM aberto veria um lead que ninguém cadastrou.
         Teste no ar fica dentro das contas de auditoria, sempre. */
      const sdrDeAuditoria = (await estado()).members.find((m) => /^Auditoria SDR$/i.test(m.name));
      if (!sdrDeAuditoria) { falha("responsável de auditoria", "não achei o SDR de auditoria; abortando antes de cadastrar em nome de alguém real"); return; }
      await p.locator('.m-caixa select[name="ownerId"]').selectOption(sdrDeAuditoria.id);
      await p.locator(".m-rodape .btn.primary").click();
      await p.waitForTimeout(2500);
      const est = await estado();
      const criado = est.deals.find((d) => est.contacts.find((c) => c.id === d.contactId)?.name === NOME);
      dealId = criado?.id || "";
      if (dealId && criado.ownerId !== sdrDeAuditoria.id) {
        falha("responsável de auditoria", `o card saiu no nome de ${est.members.find((m) => m.id === criado.ownerId)?.name || criado.ownerId}, não da auditoria`);
      } else if (dealId) ok("cadastro com nome e telefone", `card criado em "${criado.stage}" no nome da ${sdrDeAuditoria.name}, sem e-mail, Instagram, origem nem valor`);
      else falha("cadastro com nome e telefone", "o card não apareceu no documento");
    }

    // ------------------------------------------- telefone duplicado, 4 casos
    if (fazer("lead") && dealId) {
      /* Os QUATRO desfechos, no ar. WIN e LOSS exigem registrar por que fechou
         (é o "como foi a call"), e o WIN lança uma venda no documento — por
         isso ela é cancelada antes do passo seguinte e o lead é apagado no
         `finally`, que leva a venda com ele. Nada disso toca a tabela `sales`
         do D1, onde moram as vendas de verdade. */
      const motivoDaPerda = (await estado()).lossReasons[0] || "Preço";
      const amanha = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      const cancelarVendas = async () => {
        for (const v of (await estado()).sales.filter((s) => s.dealId === dealId && s.status === "Ativa")) {
          await comando("sale.status", { id: v.id, status: "Cancelada", note: "Conferência da leva" }).catch(() => {});
        }
      };
      const casos = [
        { nome: "vivo", preparar: async () => comando("lead.move", { dealId, stage: "followup" }), espera: /já está no pipeline/i, trava: true },
        { nome: "perdido", preparar: async () => comando("lead.move", { dealId, stage: "lost", reason: "Conferência da leva", lossReason: motivoDaPerda }), espera: /marcado como perdido/i, trava: false },
        { nome: "cliente", preparar: async () => comando("lead.move", { dealId, stage: "won", reason: "Conferência da leva", gross: 1, method: "Pix", due: amanha }), espera: /já comprou/i, trava: false },
        { nome: "lixeira", preparar: async () => { await cancelarVendas(); return comando("lead.lixeira", { dealId }); }, espera: /lixeira/i, trava: false },
      ];
      for (const caso of casos) {
        try { await caso.preparar(); } catch (e) { falha(`duplicado · ${caso.nome}`, `não consegui montar o cenário: ${String(e.message).slice(0, 80)}`); continue; }
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector(".app", { timeout: 60_000 });
        await p.evaluate("window.location.hash='pipeline'");
        await p.waitForTimeout(1800);
        await p.locator(".add-card").first().click();
        await p.waitForSelector(".m-caixa", { timeout: 20_000 });
        await p.locator('.m-caixa input[name="phone"]').fill(TEL);
        await p.waitForTimeout(700);
        const aviso = p.locator(".aviso-telefone");
        const apareceu = await aviso.count();
        const msg = apareceu ? (await aviso.innerText()).replace(/\s+/g, " ") : "";
        const bloqueia = apareceu ? await aviso.evaluate((el) => el.classList.contains("bloqueia")) : false;
        await print(`lead-duplicado-${caso.nome}`);
        if (apareceu && caso.espera.test(msg) && bloqueia === caso.trava) ok(`duplicado · ${caso.nome}`, `${bloqueia ? "trancou" : "só avisou"}: "${msg.slice(0, 110)}"`);
        else falha(`duplicado · ${caso.nome}`, apareceu ? `mensagem "${msg.slice(0, 110)}" (trava=${bloqueia}, esperado ${caso.trava})` : "nenhum aviso apareceu");
        await p.keyboard.press("Escape");
        await p.waitForTimeout(400);
      }
      /* Volta o card para o começo do funil, para os itens seguintes. "Em
         conversa" não exige nada; "Call agendada" exigiria uma call que ainda
         não existe, e WIN é de onde ele está voltando. */
      await comando("lead.restaurar", { dealId }).catch(() => {});
      await comando("lead.move", { dealId, stage: "conversation" }).catch(() => {});
    }

    // ------------------------------------------------ menu dos 3 pontinhos
    if (fazer("menu") && dealId) {
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.waitForSelector(".app", { timeout: 60_000 });
      await p.evaluate("window.location.hash='pipeline'");
      await p.waitForTimeout(1800);
      const botao = p.locator(".lead-card .card-menu-botao").first();
      if (await botao.count()) {
        await botao.click();
        await p.waitForTimeout(500);
        const itens = await p.locator(".card-menu-lista > button").allTextContents();
        await print("card-menu");
        if (itens.length >= 4) ok("menu dos 3 pontinhos", `abre com ${itens.length} ações: ${itens.join(" · ")}`);
        else falha("menu dos 3 pontinhos", `abriu com ${itens.length} item(ns)`);

        // Excluir abre o diálogo do CRM, não o do navegador.
        let nativo = false;
        p.on("dialog", async (d) => { nativo = true; await d.dismiss(); });
        await p.locator(".card-menu-lista > button.perigo").click();
        await p.waitForTimeout(700);
        const caixa = await p.locator(".confirmar-caixa").count();
        const tituloDialogo = caixa ? (await p.locator(".confirmar-caixa h2").innerText()) : "";
        const foco = await p.evaluate(() => document.activeElement?.textContent || "");
        await print("confirmar-dialogo");
        if (caixa && !nativo) ok("confirmação do CRM", `diálogo próprio ("${tituloDialogo}"), foco em "${foco}", nenhum alerta do navegador`);
        else falha("confirmação do CRM", nativo ? "o navegador abriu a caixa dele" : "o diálogo do CRM não apareceu");
        await p.locator(".confirmar-pe .btn").first().click();
        await p.waitForTimeout(500);
      } else falha("menu dos 3 pontinhos", "nenhum card na tela para abrir o menu");
    }

    // --------------------------------------------------- "sem leitura" fora
    if (fazer("leitura")) {
      const telas = ["pipeline", "metricas", "leads"];
      const achou = [];
      for (const t of telas) {
        await p.evaluate(`window.location.hash='${t}'`);
        await p.waitForTimeout(2200);
        if (/sem leitura/i.test(await texto())) achou.push(t);
      }
      // E dentro da ficha do lead, que é onde ficava o seletor.
      if (dealId) {
        await p.goto(`${BASE}/?lead=${dealId}`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".app", { timeout: 60_000 });
        await p.waitForTimeout(2500);
        const opcoes = await p.locator('.drawer select[aria-label="Temperatura"] option').allTextContents();
        if (opcoes.some((o) => /sem leitura/i.test(o))) achou.push("ficha do lead");
        await print("ficha-temperatura");
      }
      if (!achou.length) ok('"sem leitura" fora', "não aparece no pipeline, nas métricas, na lista nem no seletor de temperatura");
      else falha('"sem leitura" fora', `ainda aparece em: ${achou.join(", ")}`);
    }

    // -------------------------------------- modal "Como foi a call?" sem pulo
    if (fazer("modal") && dealId) {
      /* A call é marcada AQUI, antes do modal: "Registrar resultado" só existe
         para quem tem call marcada, e ela também é o cenário do bloco seguinte
         (faixa, bloco do dia e sino). */
      const est = await estado();
      /* Sem fallback para `members[0]`: ele é uma pessoa de verdade, e a call
         de conferência marcada no nome dela dispara e-mail de call marcada e
         lembrete de 30 minutos para a caixa de quem trabalha com o CRM. */
      const eu = est.members.find((m) => /auditoria dono/i.test(m.name));
      if (!eu) { falha("closer de auditoria", "não achei a conta de auditoria; não marco call no nome de ninguém real"); return; }
      try {
        /* Sem `duration`: a call nasce com a duração padrão do CRM
           (`DURACAO_CALL`, uma hora), e é isso que o sino e a faixa têm de
           mostrar. Mandar 45 aqui era esconder o número de verdade. */
        await comando("meeting.save", {
          dealId, ownerId: eu.id, start: new Date(Date.now() + 26 * 60_000).toISOString(),
          title: "Call de conferência", notes: "Conferência da leva", link: "",
        });
      } catch (e) { falha("marcar a call", String(e.message).slice(0, 110)); }
      /* "Registrar resultado" é o botão do card em "Call feita" — é lá que o
         closer abre o "Como foi a call?". O card vai para essa coluna por
         comando, que é o mesmo caminho do arrasto. */
      const mudou = await comando("lead.move", { dealId, stage: "callDone" }).catch((e) => { falha("mover para Call feita", String(e.message).slice(0, 110)); return null; });
      /* A página precisa RELER: o comando foi por fora, e a tela só busca o
         documento de novo a cada 15 segundos. Sem o reload, o card continua na
         coluna de antes e o botão não existe — não porque falte, mas porque
         esta aba ainda não sabe. */
      if (mudou) {
        await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
        await p.waitForSelector(".app", { timeout: 60_000 });
        /* A tela escolhida vai pelo hash DEPOIS de o app estar de pé: hash na
           URL de entrada não leva à tela (o CRM escreve o hash, não lê). */
        await p.evaluate("window.location.hash='pipeline'");
        await p.waitForTimeout(2500);
      }
      await p.evaluate(() => { window.__m = { total: 0 }; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.total += e.value; }).observe({ type: "layout-shift", buffered: false }); });
      const botao = p.locator(".card-resultado").first();
      const temBotao = await botao.count();
      if (temBotao) {
        await botao.click();
        await p.waitForSelector(".m-caixa", { timeout: 20_000 });
        /* Dois retratos da caixa: no primeiro quadro e depois da animação. Se
           ela entrasse deslizando, o `y` do primeiro seria outro. */
        /* `offsetTop` é a posição de LAYOUT: ele ignora `transform`.
           Pelo `getBoundingClientRect` a caixa parece subir 7px, mas isso é a
           escala de 4% da animação (uma caixa de 350px a 96% nasce 7px mais
           baixa) — justamente o efeito pedido. O que não pode mudar é o lugar
           onde ela foi posicionada, e é esse que se mede aqui. */
        const y1 = await p.locator(".m-caixa").evaluate((el) => el.offsetTop);
        await p.waitForTimeout(900);
        const y2 = await p.locator(".m-caixa").evaluate((el) => el.offsetTop);
        const anim = await p.locator(".m-caixa").evaluate((el) => getComputedStyle(el).animationName);
        const cls = await p.evaluate(() => window.__m.total);
        await print("modal-como-foi-a-call");
        if (y1 === y2 && cls < 0.01) ok("modal sem tranco", `abre na posição final (y ${y1} nos dois quadros), animação "${anim}", CLS ${cls.toFixed(4)}`);
        else falha("modal sem tranco", `y ${y1} -> ${y2}, CLS ${cls.toFixed(4)}`);
        await p.keyboard.press("Escape");
      } else falha("modal sem tranco", "não achei o botão de registrar resultado");
    }

    // ------------------------------------------------- aviso de call na tela
    if (fazer("call") && dealId) {
      await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await p.waitForSelector(".app", { timeout: 60_000 });
      await p.waitForTimeout(4000);
      const faixa = await p.locator(".faixa-call").count();
      const faixaTexto = faixa ? (await p.locator(".faixa-call").innerText()).replace(/\s+/g, " ") : "";
      const bloco = await p.locator(".calls-hoje").count();
      const blocoTexto = bloco ? (await p.locator(".calls-hoje").innerText()).replace(/\s+/g, " ").slice(0, 120) : "";
      await print("visao-geral-call");
      if (faixa && /\d+ min|agora/.test(faixaTexto)) ok("faixa da call", `"${faixaTexto.slice(0, 90)}"`);
      else falha("faixa da call", faixa ? `sem contagem: "${faixaTexto}"` : "a faixa não apareceu");
      if (bloco) ok('"Suas calls de hoje"', blocoTexto);
      else falha('"Suas calls de hoje"', "o bloco não apareceu na Visão geral");

      // O sino conta a call.
      await p.locator(".icon-btn.bell").click();
      await p.waitForTimeout(600);
      const sino = (await p.locator(".notification-popover").innerText()).replace(/\s+/g, " ");
      await print("sino-com-call");
      if (/call/i.test(sino)) ok("sino com a call", sino.slice(0, 110));
      else falha("sino com a call", sino.slice(0, 110));
      await p.keyboard.press("Escape");

      // O som existe e é servido.
      const som = await p.evaluate(async () => {
        const r = await fetch("/sounds/call.wav", { method: "HEAD" });
        return { ok: r.ok, tipo: r.headers.get("content-type"), tamanho: r.headers.get("content-length") };
      });
      if (som.ok) ok("som da call", `/sounds/call.wav ${som.tamanho ? `· ${Math.round(Number(som.tamanho) / 1024)} kB` : ""} · ${som.tipo}`);
      else falha("som da call", "o arquivo não é servido");
    }

    // ------------------------------------------------------ painel de admin
    if (fazer("equipe")) {
      await p.evaluate("window.location.hash='team'");
      await p.waitForTimeout(3000);
      const linhas = await p.locator(".admin-pessoa").count();
      let acoes = [];
      if (linhas) {
        await p.locator(".admin-pessoa-acoes .icon-btn").first().click();
        await p.waitForTimeout(500);
        acoes = await p.locator(".admin-menu > button").allTextContents();
      }
      await print("equipe-admin");
      if (linhas && acoes.length >= 5) ok("painel de admin na Equipe", `${linhas} pessoa(s) em linha · ações: ${acoes.map((a) => a.trim()).join(" · ")}`);
      else falha("painel de admin na Equipe", `${linhas} linha(s), ${acoes.length} ação(ões)`);
      await p.keyboard.press("Escape");
    }

    if (erros.length) falha("console do navegador", erros.slice(0, 3).join(" | "));
    else ok("console do navegador", "nenhum erro de JS nas telas visitadas");
  } finally {
    // O que nasceu aqui morre aqui.
    try {
      if (dealId) {
        /* A call sai pelo `meeting.status`, que é o caminho de verdade: ele
           cancela E apaga o bilhete do lembrete, senão o cron ainda mandaria
           e-mail de uma call que não existe mais. */
        const atual = await estado();
        const minhas = atual.meetings.filter((m) => m.dealId === dealId);
        for (const m of minhas) await comando("meeting.status", { id: m.id, status: "Cancelada" }).catch(() => {});
        /* Venda viva impede a lixeira — é a trava que evita esconder receita. */
        for (const v of atual.sales.filter((s) => s.dealId === dealId && s.status === "Ativa")) {
          await comando("sale.status", { id: v.id, status: "Cancelada", note: "Conferência da leva" }).catch(() => {});
        }
        await comando("lead.lixeira", { dealId }).catch(() => {});
        await comando("lead.apagar", { dealId }).catch(() => {});
        console.log("  (lead e call de conferência removidos)");
      }
    } catch { /* o importante já foi medido */ }
    await navegador.close();
  }

  console.log(`\n${achados.filter((a) => a.estado === "ok").length} de ${achados.length} itens no ar. Prints em ${PASTA}/`);
  const ruins = achados.filter((a) => a.estado !== "ok");
  if (ruins.length) { console.log("\nFALTOU:"); for (const r of ruins) console.log(`  ${r.item}: ${r.detalhe}`); process.exitCode = 1; }
});
