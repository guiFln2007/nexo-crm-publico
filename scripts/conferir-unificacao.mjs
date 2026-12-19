// A unificação dos ids não mexeu em número nenhum — provado dos dois lados.
//
// PARTE 1, a conta. O documento de ANTES está no backup que `unificar-ids.mjs`
// gravou; o de DEPOIS é o que está no ar. As duas versões passam pelas MESMAS
// funções que `/api/desempenho` usa (`calcularDesempenho`, `calcularComissoes`,
// `depoisDoReset`, `semArquivados`) com as MESMAS vendas da tabela `sales`. Se
// repontar id tivesse perdido um card, um SDR ou um closer, a comparação
// linha a linha acusaria aqui.
//
// PARTE 2, a tela. `curl 200` não prova que a tela funciona: um
// `ReferenceError` no render derruba a árvore do React e o servidor continua
// respondendo 200 com a casca da página. Então Desempenho, Comissões, a Agenda
// do Caio e o Meu desempenho do Kaio são abertos num navegador de verdade,
// com conta de auditoria, e o console tem de ficar limpo.
//
//   node scripts/conferir-unificacao.mjs --backup=backups/unificar-ids-...
//   node scripts/conferir-unificacao.mjs --backup=... --so=conta
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const SO = arg("so", "");
const PASTA = "auditoria-celular/unificacao";
mkdirSync(PASTA, { recursive: true });

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const semNbsp = (s) => String(s).replace(/\s+/g, " ");
const real = (c) => semNbsp((Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
function d1(sql) {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}

/** O backup mais novo, quando não vem por parâmetro. */
function acharBackup() {
  const dado = arg("backup", "");
  if (dado) return dado;
  const pastas = readdirSync("backups").filter((f) => f.startsWith("unificar-ids-")).sort();
  if (!pastas.length) throw new Error("nenhum backup de unificação em backups/. Passe --backup=…");
  return join("backups", pastas[pastas.length - 1]);
}

/* QUEM conferir sai do backup da rodada, não de uma lista escrita aqui: é o
   `unificar-ids.mjs` que decidiu o alvo, e repetir e-mail de gente em mais um
   arquivo versionado é dado pessoal a mais no histórico do git por nada. */
const backup = acharBackup();
const pares = JSON.parse(readFileSync(join(backup, "pares.json"), "utf8"));
if (!pares.length) throw new Error(`o backup ${backup} não tem par nenhum.`);

// ---------------------------------------------------------------------------
// Parte 1 — a conta, antes contra depois
// ---------------------------------------------------------------------------
async function conferirAConta() {
  console.log(`\n== A conta (antes: ${backup}) ==`);

  await build({
    entryPoints: ["scripts/_contas-do-desempenho.ts"],
    bundle: true, platform: "node", format: "esm",
    outfile: ".sites-runtime/contas-do-desempenho.mjs",
    alias: { "cloudflare:workers": "./tests/stub-workers.mjs" },
    logLevel: "silent",
  });
  const { calcularDesempenho, calcularComissoes, depoisDoReset, semArquivados, upgradeState } =
    await import("../.sites-runtime/contas-do-desempenho.mjs");

  const antesRow = JSON.parse(readFileSync(join(backup, "workspace-main.json"), "utf8"));
  const [depoisRow] = d1("SELECT id, owner_id, revision, data FROM crm_workspaces WHERE id = 'main'");
  const estados = {
    antes: upgradeState(JSON.parse(antesRow.data), antesRow.owner_id),
    depois: upgradeState(JSON.parse(depoisRow.data), depoisRow.owner_id),
  };

  /* O mês corrente, que é o recorte da conversa de comissão, e os 30 dias, que
     é o padrão da tela. Os dois, porque o reset corta por data e um erro de
     repontar id pode aparecer só num dos recortes. */
  const hoje = new Date().toISOString().slice(0, 10);
  const periodos = [
    { nome: "mês corrente", de: `${hoje.slice(0, 7)}-01`, ate: hoje },
    { nome: "últimos 30 dias", de: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), ate: hoje },
  ];

  for (const per of periodos) {
    const vendas = d1(
      `SELECT id, deal_id, net_cents, partner_cents, paid_at FROM sales
        WHERE deal_id IS NOT NULL AND deal_id <> '' AND archived_at IS NULL
          AND status = 'aprovada' AND paid_at IS NOT NULL
          AND paid_at >= '${per.de}T00:00:00.000Z' AND paid_at <= '${per.ate}T23:59:59.999Z'`,
    ).map((r) => ({
      saleId: String(r.id ?? ""), dealId: r.deal_id ?? null,
      netCents: Number(r.net_cents ?? 0),
      operacaoCents: Number(r.net_cents ?? 0) + Number(r.partner_cents ?? 0),
      paidAt: r.paid_at ?? null,
    }));

    const conta = (estado) => {
      const paraComissao = vendas.filter((v) => v.dealId).map((v, i) => ({
        saleId: v.saleId || `${v.dealId}:${v.paidAt}:${i}`,
        dealId: v.dealId, paidAt: v.paidAt, operacaoCents: v.operacaoCents,
      }));
      const comissoes = calcularComissoes(semArquivados(estado), paraComissao);
      return calcularDesempenho(depoisDoReset(estado), vendas, { de: per.de, ate: per.ate }, comissoes);
    };

    const a = conta(estados.antes), b = conta(estados.depois);
    console.log(`\n-- ${per.nome} (${per.de} a ${per.ate}), ${vendas.length} venda(s) amarrada(s) a lead --`);

    /* A comparação é por NOME, não por id: o id é justamente o que mudou. Se
       o número seguir a pessoa, a unificação foi transparente. */
    const porNome = (lista) => new Map((lista ?? []).map((x) => [x.nome ?? x.name ?? x.id, x]));
    for (const tabela of ["sdrs", "closers"]) {
      const ma = porNome(a[tabela]), mb = porNome(b[tabela]);
      const nomes = [...new Set([...ma.keys(), ...mb.keys()])].sort();
      for (const nome of nomes) {
        const x = ma.get(nome), y = mb.get(nome);
        if (!x) { falha(`${tabela}: "${nome}" apareceu só DEPOIS`); continue; }
        if (!y) { falha(`${tabela}: "${nome}" sumiu da tabela ${tabela}`); continue; }
        const campos = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => k !== "id" && k !== "memberId");
        const dif = campos.filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
        if (dif.length) falha(`${tabela} · ${nome}: mudou ${dif.map((k) => `${k} ${JSON.stringify(x[k])} -> ${JSON.stringify(y[k])}`).join("; ")}`);
        else ok(`${tabela} · ${nome}: idêntico (${campos.length} campo(s))`);
      }
    }

    const ca = a.comissoes, cb = b.comissoes;
    if (!ca || !cb) { falha("a resposta não traz o bloco de comissões"); continue; }
    if (ca.totalCaixaCents === cb.totalCaixaCents) ok(`comissões · caixa repartido: ${real(cb.totalCaixaCents)}, igual a antes`);
    else falha(`comissões · caixa foi de ${real(ca.totalCaixaCents)} para ${real(cb.totalCaixaCents)}`);
    if ((ca.rateios ?? []).length === (cb.rateios ?? []).length) ok(`comissões · ${(cb.rateios ?? []).length} venda(s) rateada(s), igual a antes`);
    else falha(`comissões · rateios foram de ${(ca.rateios ?? []).length} para ${(cb.rateios ?? []).length}`);

    if (ca.totalDistribuidoCents === cb.totalDistribuidoCents) ok(`comissões · distribuído: ${real(cb.totalDistribuidoCents)}, igual a antes`);
    else falha(`comissões · distribuído foi de ${real(ca.totalDistribuidoCents)} para ${real(cb.totalDistribuidoCents)}`);
    if (cb.totalDistribuidoCents === cb.totalCaixaCents) ok("comissões · o caixa continua fechando inteiro");
    else falha(`comissões · o caixa não fecha: ${real(cb.totalDistribuidoCents)} distribuído de ${real(cb.totalCaixaCents)}`);

    /* `comissaoCents`, e não um nome inventado: campo que não existe lê
       `undefined` dos dois lados e a comparação passa sem ter conferido nada.
       Daí a trava abaixo. */
    const pa = porNome(ca.porPessoa), pb = porNome(cb.porPessoa);
    if (!(cb.porPessoa ?? []).length) falha("comissões · a lista por pessoa veio vazia");
    for (const nome of [...new Set([...pa.keys(), ...pb.keys()])].sort()) {
      const x = pa.get(nome), y = pb.get(nome);
      if (!x || !y) { falha(`comissões: "${nome}" existe só ${x ? "antes" : "depois"}`); continue; }
      if (typeof y.comissaoCents !== "number") { falha(`comissões · ${nome}: sem o campo comissaoCents`); continue; }
      if (x.comissaoCents === y.comissaoCents && x.vendas === y.vendas) ok(`comissões · ${nome}: ${real(y.comissaoCents)} em ${y.vendas} venda(s), igual a antes`);
      else falha(`comissões · ${nome}: ${real(x.comissaoCents)}/${x.vendas} venda(s) -> ${real(y.comissaoCents)}/${y.vendas}`);
      if (x.senior === y.senior) { if (y.senior) ok(`comissões · ${nome}: segue sênior`); }
      else falha(`comissões · ${nome}: a marca de sênior mudou (${x.senior} -> ${y.senior})`);
    }

    const avisos = (r) => (r.comissoes?.avisos ?? []).length;
    if (avisos(a) === avisos(b)) ok(`comissões · ${avisos(b)} venda(s) com aviso, igual a antes`);
    else falha(`comissões · vendas com aviso foram de ${avisos(a)} para ${avisos(b)}`);
  }

  // A agenda: as regras de cada um têm de estar todas, no id novo.
  console.log("\n-- agenda --");
  for (const p of pares) {
    const velhas = Number(d1(`SELECT COUNT(*) AS n FROM agenda_regras WHERE member_id = '${p.descartar}'`)[0].n);
    const novas = Number(d1(`SELECT COUNT(*) AS n FROM agenda_regras WHERE member_id = '${p.manter}'`)[0].n);
    const esperado = (() => {
      try { return JSON.parse(readFileSync(join(backup, "agenda_regras.json"), "utf8")).filter((r) => r.member_id === p.descartar).length; }
      catch { return 0; }
    })();
    if (velhas) falha(`${p.nome}: ${velhas} regra(s) de agenda ainda no id velho`);
    else if (novas === esperado) ok(`${p.nome}: ${novas} regra(s) de agenda, as mesmas de antes, no id da conta`);
    else falha(`${p.nome}: ${novas} regra(s) no id novo, esperava ${esperado}`);

    const noDoc = (estados.depois.disponibilidade ?? []).filter((d) => d.memberId === p.manter).length;
    const noDocAntes = (estados.antes.disponibilidade ?? []).filter((d) => d.memberId === p.descartar).length;
    if (noDoc === noDocAntes) ok(`${p.nome}: ${noDoc} faixa(s) de disponibilidade no documento, igual a antes`);
    else falha(`${p.nome}: disponibilidade no documento foi de ${noDocAntes} para ${noDoc}`);
  }
}

// ---------------------------------------------------------------------------
// Parte 2 — a tela, num navegador de verdade
// ---------------------------------------------------------------------------
async function conferirATela() {
  console.log("\n== A tela ==");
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

      /* O console só passa a contar DEPOIS do login. Antes dele a tela de
         entrada consulta `/api/crm` e leva 401 na cara — é assim que o CRM
         descobre que ninguém está logado, e o navegador registra isso como
         erro de recurso. Ouvir desde o `goto` acusaria o funcionamento normal
         da porta de entrada. A URL vai no texto da falha: erro de console sem
         dizer de quem é custa uma rodada inteira para descobrir. */
      p.on("console", (m) => { if (m.type() === "error") erros.push(semNbsp(m.text()).slice(0, 200)); });
      p.on("response", (r) => {
        if (r.status() >= 400) erros.push(`${r.status()} em ${new URL(r.url()).pathname}${new URL(r.url()).search}`);
      });

      /* O documento como o CRM o entrega: é aqui que se vê se o cadastro e a
         conta passaram a ser a mesma pessoa. O `actor` vem da MESMA resposta,
         então se o id do membro não casasse mais com o do login, o CRM nem
         deixaria entrar. */
      const crm = await p.evaluate(async () => {
        const r = await (await fetch("/api/crm", { credentials: "same-origin" })).json();
        return { membros: (r.state?.members ?? []).map((m) => ({ id: m.id, nome: m.name, email: m.email, senior: !!m.senior, funcao: m.funcao })), ator: r.actor };
      });
      const contas = d1("SELECT id, email, name FROM users");
      for (const par of pares) {
        const alvo = par.email.toLowerCase();
        const m = crm.membros.find((x) => (x.email || "").toLowerCase() === alvo);
        const u = contas.find((x) => x.email === alvo);
        if (!m || !u) { falha(`${par.nome}: não achei nos dois lados`); continue; }
        if (m.id === u.id) ok(`${m.nome}: um id só nas duas pontas (${m.id})`);
        else falha(`${m.nome}: cadastro ${m.id} ainda difere da conta ${u.id}`);
        if (m.senior) ok(`${m.nome}: segue marcado como sênior`);
        else falha(`${m.nome}: PERDEU a marca de sênior`);
        if (m.nome === u.name) ok(`${m.nome}: o nome bate na conta e no cadastro`);
        else falha(`${m.nome}: a conta ainda se chama "${u.name}"`);
      }

      // Desempenho e Comissões, as duas visões, com print.
      await p.evaluate("window.location.hash='experiments'");
      await p.waitForTimeout(4000);
      const txtDesempenho = semNbsp(await p.locator(".app").innerText());
      await p.screenshot({ path: `${PASTA}/desempenho.png`, fullPage: true });
      for (const { nome } of pares) {
        if (txtDesempenho.includes(nome)) ok(`Desempenho: "${nome}" aparece na tela`);
        else falha(`Desempenho: "${nome}" NÃO aparece na tela`);
      }
      const botaoComissoes = p.getByRole("button", { name: /Comiss/i }).first();
      if (await botaoComissoes.count()) {
        await botaoComissoes.click();
        await p.waitForTimeout(2500);
        const txt = semNbsp(await p.locator(".app").innerText());
        await p.screenshot({ path: `${PASTA}/comissoes.png`, fullPage: true });
        if (/R\$\s?[\d.]+,\d{2}/.test(txt)) ok("Comissões: a tela mostra valor em real");
        else falha("Comissões: nenhum valor em real na tela");
        for (const { nome } of pares) {
          if (txt.includes(nome)) ok(`Comissões: "${nome}" na lista`);
          else falha(`Comissões: "${nome}" fora da lista`);
        }
      } else falha("não achei o botão de Comissões no Desempenho");

      /* A Agenda de cada um, pela API. Quantas regras ESPERAR sai do backup:
         número escrito no teste envelhece no dia em que alguém mexe na própria
         agenda, e aí a conferência acusa defeito onde houve trabalho. */
      const regrasNoBackup = (() => {
        try { return JSON.parse(readFileSync(join(backup, "agenda_regras.json"), "utf8")); }
        catch { return []; }
      })();
      for (const par of pares) {
        const m = crm.membros.find((x) => (x.email || "").toLowerCase() === par.email.toLowerCase());
        if (!m) continue;
        /* `closerId` de quem NÃO é closer é ignorado pela rota, que então
           devolve a agenda de todos (`ids = closers.map(...)`). Conferir o
           número nesse caso leria 40 regras onde a pessoa tem zero e
           relataria defeito onde não há. A agenda é dos closers. */
        if (m.funcao !== "Closer") { ok(`Agenda: ${par.nome} é ${m.funcao || "sem função"}, não tem agenda própria para conferir`); continue; }
        const esperado = regrasNoBackup.filter((r) => r.member_id === par.descartar || r.member_id === par.manter).length;
        const agenda = await p.evaluate(async (id) => {
          const hoje = new Date().toISOString().slice(0, 10);
          const r = await fetch(`/api/agenda?de=${hoje}&ate=${hoje}&closerId=${id}`, { credentials: "same-origin" });
          const j = await r.json();
          return { status: r.status, regras: (j.regras ?? []).length, closers: (j.closers ?? []).map((c) => c.id), erro: j.error };
        }, m.id);
        if (agenda.status !== 200) { falha(`Agenda de ${par.nome}: /api/agenda respondeu ${agenda.status} (${agenda.erro ?? ""})`); continue; }
        if (agenda.regras === esperado) ok(`Agenda de ${par.nome}: ${esperado} regra(s) respondem no id novo`);
        else falha(`Agenda de ${par.nome}: a API devolveu ${agenda.regras} regra(s), esperava ${esperado}`);
        if (agenda.closers?.includes(m.id)) ok(`Agenda: ${par.nome} está no filtro de closers com o id novo`);
        else falha(`Agenda: ${par.nome} não está no filtro de closers`);
      }

      await p.evaluate("window.location.hash='agenda'");
      await p.waitForTimeout(4000);
      await p.screenshot({ path: `${PASTA}/agenda.png`, fullPage: true });

      // Meu desempenho: a Visão geral trocada para pessoa, com o id novo.
      for (const par of pares) {
        const m = crm.membros.find((x) => (x.email || "").toLowerCase() === par.email.toLowerCase());
        if (!m) continue;
        const meu = await p.evaluate(async (id) => {
          const hoje = new Date().toISOString().slice(0, 10);
          const de = `${hoje.slice(0, 7)}-01`;
          const r = await fetch(`/api/dashboard?de=${de}&ate=${hoje}&escopo=pessoa&memberId=${id}`, { credentials: "same-origin" });
          return { status: r.status, corpo: await r.json() };
        }, m.id);
        if (meu.status !== 200) { falha(`Meu desempenho de ${par.nome}: /api/dashboard respondeu ${meu.status} (${meu.corpo?.error ?? ""})`); continue; }
        const chaves = Object.keys(meu.corpo ?? {}).length;
        if (chaves > 3) ok(`Meu desempenho de ${par.nome}: 200 com o id novo, ${chaves} bloco(s)`);
        else falha(`Meu desempenho de ${par.nome}: resposta vazia (${chaves} chave(s))`);
      }
      await p.evaluate("window.location.hash='dashboard'");
      await p.waitForTimeout(3500);
      await p.screenshot({ path: `${PASTA}/visao-geral.png`, fullPage: true });

      /* O erro de rede do pedido abortado pelo próprio app não conta: ele
         aparece quando a tela troca no meio de uma busca. */
      const reais = erros.filter((e) => !/aborted|AbortError|Failed to fetch/i.test(e));
      if (!reais.length) ok("console limpo nas quatro telas");
      else for (const e of reais) falha(`console: ${e}`);
    } finally {
      await navegador.close();
    }
  });
}

if (SO !== "tela") await conferirAConta();
if (SO !== "conta") await conferirATela();

console.log(`\n${falhas.length ? `${falhas.length} FALHA(S)` : "tudo certo"} · prints em ${PASTA}`);
process.exitCode = falhas.length ? 1 : 0;
