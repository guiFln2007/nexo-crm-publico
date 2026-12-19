// A tela de Comissões, no CRM publicado, num navegador de verdade.
//
// `curl 200` não prova que a tela funciona: um `ReferenceError` no render
// derruba a árvore do React e o servidor continua respondendo 200 com a casca
// da página. Então aqui a conferência é: abrir, trocar para Comissões, ler os
// números que apareceram e confirmar que o console ficou limpo.
//
// E a coluna Comissão do Desempenho é lida da MESMA passada, porque as duas
// vêm da mesma resposta — se discordarem, é bug.
//
//   node scripts/conferir-comissoes.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const PASTA = "auditoria-celular/comissoes";
mkdirSync(PASTA, { recursive: true });

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
/* `toLocaleString('pt-BR')` separa o "R$" do número com espaço NÃO QUEBRÁVEL
   (U+00A0), e o `innerText` da página passa por `\s+ -> " "`, que o converte em
   espaço comum. Comparar os dois direto falha num texto que parece idêntico na
   tela — então os dois lados passam pela mesma normalização. */
const semNbsp = (s) => String(s).replace(/\s+/g, " ");
const real = (c) => semNbsp((Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

await comContasDeAuditoria(async (vars) => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1600, height: 1000 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  const erros = [];
  p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 200)));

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

    /* A API primeiro: é dela que sai o número que a tela tem de repetir. O mês
       inteiro, porque comissão é conversa de fechamento de mês. */
    const mes = new Date();
    const de = `${mes.getFullYear()}-${String(mes.getMonth() + 1).padStart(2, "0")}-01`;
    const ate = new Date().toISOString().slice(0, 10);
    const api = await p.evaluate(async ({ de, ate }) => {
      const r = await fetch(`/api/desempenho?de=${de}&ate=${ate}`, { credentials: "same-origin" });
      return { status: r.status, ...(await r.json()) };
    }, { de, ate });

    if (api.status !== 200) { falha(`/api/desempenho respondeu ${api.status}: ${api.error || ""}`); return; }
    if (!api.comissoes) { falha("a resposta não traz o bloco de comissões"); return; }

    const c = api.comissoes;
    ok(`/api/desempenho de ${de} a ${ate}: ${c.rateios.length} venda(s), ${c.porPessoa.length} pessoa(s), caixa ${real(c.totalCaixaCents)}`);
    ok(`  combinado: dono ${c.config.donoPercent}% · SDR comum ${c.config.sdrPercent}% · closer comum ${c.config.closerPercent}% · sêniores ${c.seniores.map((s) => s.nome).join(" e ") || "NENHUM"}`);

    /* A promessa da tela, conferida venda a venda ANTES de olhar a tela: a
       soma das fatias é o caixa exato. Um centavo perdido aqui é alguém que
       não recebeu. */
    let fecham = 0;
    for (const r of c.rateios) {
      const soma = r.fatias.reduce((n, f) => n + f.centavos, 0);
      if (soma === r.caixaCents && r.fechaCem) fecham += 1;
      else falha(`  ${r.lead}: caixa ${real(r.caixaCents)} mas as fatias somam ${real(soma)}${r.aviso ? ` (${r.aviso})` : ""}`);
    }
    if (fecham === c.rateios.length) ok(`  as ${fecham} venda(s) fecham em 100% do caixa, centavo a centavo`);
    if (c.totalDistribuidoCents === c.totalCaixaCents) ok(`  e o total distribuído é o caixa inteiro: ${real(c.totalCaixaCents)}`);
    else falha(`  distribuído ${real(c.totalDistribuidoCents)} contra caixa ${real(c.totalCaixaCents)}`);

    for (const t of c.porPessoa) {
      ok(`  ${t.nome}${t.dono ? " (dono)" : t.senior ? " (sênior)" : ""} · ${t.funcao || "—"} · ${t.vendas} venda(s) · ${real(t.comissaoCents)}`);
    }
    for (const r of c.rateios.slice(0, 6)) {
      const lista = r.fatias.map((f) => `${f.nome.split(" ")[0]} ${f.papel} ${real(f.centavos)}`).join(" · ");
      ok(`  ${r.paidAt.slice(0, 10)} · ${r.lead} · caixa ${real(r.caixaCents)} -> ${lista}`);
    }
    if (c.avisos.length) {
      for (const r of c.avisos) console.log(`  (aviso) ${r.paidAt.slice(0, 10)} · ${r.lead} — ${r.aviso ?? "soma diferente do caixa"}`);
    }

    /* A coluna Comissão das tabelas contra o relatório. A fatia do DONO não
       entra em nenhuma das duas: ele não é avaliado como closer nem como SDR. */
    for (const t of c.porPessoa.filter((x) => !x.dono)) {
      const naTabela = (api.closers.find((x) => x.id === t.pessoaId)?.comissaoCents ?? 0)
        + (api.sdrs.find((x) => x.id === t.pessoaId)?.comissaoCents ?? 0);
      if (naTabela === t.comissaoCents) ok(`  a coluna Comissão de ${t.nome} bate com o relatório (${real(naTabela)})`);
      else falha(`  ${t.nome}: tabela ${real(naTabela)} contra relatório ${real(t.comissaoCents)}`);
    }

    // Agora a TELA.
    await p.evaluate("window.location.hash='experiments'");
    await p.waitForTimeout(3500);
    const temDesempenho = await p.locator(".desemp-tabela").count();
    if (!temDesempenho) { falha("o painel de desempenho não abriu"); return; }

    const colunas = await p.locator(".desemp-tabela thead th").allTextContents();
    if (!colunas.length) ok("as tabelas do Desempenho estão vazias no período (sem cabeçalho para ler)");
    else if (colunas.some((c) => /comiss/i.test(c))) ok(`a tabela do Desempenho tem a coluna Comissão (${colunas.map((c) => c.trim()).filter(Boolean).join(" · ")})`);
    else falha(`sem coluna Comissão no Desempenho: ${colunas.join(" · ")}`);
    await p.screenshot({ path: `${PASTA}/desempenho-com-comissao.png` });

    const botao = p.locator(".desemp-filtros .view-switch button", { hasText: /^Comissões$/ });
    if (!(await botao.count())) {
      const barra = (await p.locator(".desemp-filtros").innerText().catch(() => "(sem barra de filtros)")).replace(/\s+/g, " ");
      const abas = (await p.locator(".tabs").innerText().catch(() => "(sem abas)")).replace(/\s+/g, " ");
      falha(`não achei o botão da visão Comissões · abas: "${abas}" · barra: "${barra}"`);
      return;
    }
    await botao.click();
    await p.waitForTimeout(2000);

    const texto = semNbsp(await p.locator("body").innerText());
    const c2 = api.comissoes;

    if (!c2.rateios.length) {
      if (/Nenhuma venda amarrada a um lead/i.test(texto)) ok("sem venda no período, e a tela diz por quê");
      else falha(`sem venda no período, mas a tela não explica: "${texto.slice(0, 200)}"`);
    } else {
      if (/Comissões do período/.test(texto)) ok("a visão Comissões abriu");
      else falha("a visão Comissões não apareceu");
      if (/Venda por venda/.test(texto)) ok("e traz a lista de venda por venda");
      else falha("a lista de venda por venda não apareceu");
      if (/caixa da operação/i.test(texto)) ok("e diz qual é a base do cálculo na própria tela");
      else falha("a tela não diz qual é a base");
      if (texto.includes(real(c2.totalDistribuidoCents))) ok(`o total da tela é o da API: ${real(c2.totalDistribuidoCents)}`);
      else falha(`a tela não mostra o total ${real(c2.totalDistribuidoCents)}`);

      /* As colunas da tabela por venda: dono, SDR, closer e uma por sênior. */
      const colunasVenda = (await p.locator(".desemp-tabela").last().locator("thead th").allTextContents()).map((x) => x.trim());
      const esperadas = ["Quando", "Lead", "Caixa", `Dono ${c2.config.donoPercent}%`, "SDR", "Closer",
        ...c2.seniores.map((s) => s.nome.split(" ")[0]), "Soma"];
      if (JSON.stringify(colunasVenda) === JSON.stringify(esperadas)) ok(`a tabela por venda tem as colunas certas: ${colunasVenda.join(" · ")}`);
      else falha(`colunas da tabela por venda: ${colunasVenda.join(" · ")} (esperado ${esperadas.join(" · ")})`);

      /* Nenhuma linha pode estar marcada como "não fecha" na tela. */
      const naoFecham = await p.locator(".desemp-nao-fecha").count();
      if (!naoFecham) ok("nenhuma linha marcada como \"não fecha\" na tela");
      else falha(`${naoFecham} linha(s) marcadas como "não fecha"`);

      for (const pes of c2.porPessoa) {
        if (texto.includes(pes.nome) && texto.includes(real(pes.comissaoCents))) ok(`  ${pes.nome} aparece com ${real(pes.comissaoCents)}`);
        else falha(`  ${pes.nome} (${real(pes.comissaoCents)}) não está na tela`);
      }
    }
    /* "Quanto você ganhou" NÃO volta: a Visão geral de quem olha o próprio
       desempenho não mostra comissão. */
    await p.evaluate("window.location.hash='dashboard'");
    await p.waitForTimeout(3000);
    const visaoGeral = (await p.locator("body").innerText()).replace(/\s+/g, " ");
    if (/quanto voc[êe] ganhou/i.test(visaoGeral)) falha('o card "Quanto você ganhou" voltou para a Visão geral');
    else ok('"Quanto você ganhou" continua fora da Visão geral');

    if (erros.length) falha(`console: ${erros.slice(0, 3).join(" | ")}`);
    else ok("nenhum erro de JS nas telas visitadas");
  } finally {
    await navegador.close();
  }
});

console.log("");
if (!falhas.length) console.log(`A tela de comissões está de pé. Prints em ${PASTA}/`);
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : 0;
