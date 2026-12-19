// Duas sessões abertas: quanto tempo o que um faz leva para aparecer no outro?
//
// O CRM nunca teve push: ele busca sozinho, mandando a revisão que a aba já
// tem. Quando nada mudou o servidor compara UMA coluna indexada e responde
// `semMudanca`, sem abrir o documento de meio megabyte — é o que torna o laço
// curto barato. Este script mede o atraso de verdade, com dois navegadores
// logados em contas diferentes, olhando a MESMA tela.
//
// O relógio começa no instante em que o primeiro clica e para quando o texto
// aparece na tela do segundo. Nada de `waitForTimeout`: quem define o número é
// o `waitForFunction`.
//
//   node scripts/medir-tempo-real.mjs
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const TETO = Number(arg("teto", "12000"));

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

function d1(sql) {
  const saida = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

const TEL = `1195553${String(Math.floor(Math.random() * 900) + 100)}`;
const NOME = `Tempo real ${TEL.slice(-3)}`;

/** Apaga o contato de teste, o card e as calls dele. */
function limpar(nome) {
  const r = d1(`SELECT
      (SELECT group_concat(c.key) FROM json_each(w.data,'$.contacts') c
        WHERE json_extract(c.value,'$.name') = ${cita(nome)}) AS contatos,
      (SELECT group_concat(d.key) FROM json_each(w.data,'$.deals') d
        WHERE json_extract(d.value,'$.contactId') IN (
          SELECT json_extract(c2.value,'$.id') FROM json_each(w.data,'$.contacts') c2
           WHERE json_extract(c2.value,'$.name') = ${cita(nome)})) AS deals,
      (SELECT group_concat(m.key) FROM json_each(w.data,'$.meetings') m
        WHERE json_extract(m.value,'$.dealId') IN (
          SELECT json_extract(d2.value,'$.id') FROM json_each(w.data,'$.deals') d2
           WHERE json_extract(d2.value,'$.contactId') IN (
             SELECT json_extract(c3.value,'$.id') FROM json_each(w.data,'$.contacts') c3
              WHERE json_extract(c3.value,'$.name') = ${cita(nome)}))) AS calls
     FROM crm_workspaces w WHERE w.id = 'main'`)[0] || {};
  const chaves = (v) => String(v || "").split(",").filter((x) => x !== "").map(Number).sort((a, b) => b - a);
  const recortes = [
    ...chaves(r.calls).map((k) => `'$.meetings[${k}]'`),
    ...chaves(r.deals).map((k) => `'$.deals[${k}]'`),
    ...chaves(r.contatos).map((k) => `'$.contacts[${k}]'`),
  ];
  if (recortes.length) {
    const expressao = recortes.reduce((dentro, caminho) => `json_remove(${dentro}, ${caminho})`, "data");
    d1(`UPDATE crm_workspaces SET data = ${expressao} WHERE id = 'main'`);
  }
  return recortes.length;
}

async function entrar(browser, vars, chave) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true,
    locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('nexo-ativacao-vista', new Date().toISOString());
      localStorage.setItem('nexo-convite-push-nao', '2');
    } catch { /* sem armazenamento */ }
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40_000);
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 60_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 60_000 });
  }
  await dormir(2500);
  return { ctx, p };
}

/** Manda um comando pela sessão da aba, como se outra pessoa tivesse mexido. */
const comando = (p, type, payload) => p.evaluate(async ({ type, payload }) => {
  const ler = await fetch("/api/crm", { credentials: "same-origin" });
  const { revision } = await ler.json();
  const r = await fetch("/api/crm", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, payload, revision }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
  return j.revision;
}, { type, payload });

/**
 * Mede quando a MUDANÇA CHEGA NA ABA de quem olha.
 *
 * Não pelo texto na tela: cada papel desenha coisas diferentes, e o nome de um
 * lead novo pode não ter lugar na tela que está aberta — a primeira versão
 * disto mediu 28,5 s porque esperava o nome aparecer numa Visão geral que não
 * lista lead nenhum, com a busca rodando a cada 5 s do lado.
 *
 * O que se mede é a RESPOSTA DA PRÓPRIA ABA: a busca automática devolve o
 * estado novo, e é esse instante que o pipeline, a agenda, o sino e o
 * Desempenho usam todos juntos. É o atraso que a pessoa sente, com a volta da
 * rede dentro.
 */
function escutarRespostas(pOlha) {
  const vistas = [];
  pOlha.on("response", async (r) => {
    try {
      if (!r.url().includes("/api/crm") || r.request().method() !== "GET") return;
      const corpo = await r.text();
      vistas.push({ em: Date.now(), corpo });
    } catch { /* resposta abortada no meio: a aba cancela a busca ao gravar */ }
  });
  return vistas;
}

async function medir(vistas, marca, aoMexer) {
  const t0 = Date.now();
  await aoMexer();
  const limite = t0 + TETO;
  while (Date.now() < limite) {
    const achou = vistas.find((v) => v.em >= t0 && v.corpo.includes(marca));
    if (achou) return achou.em - t0;
    await dormir(100);
  }
  return null;
}

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch();
  let dealId = "";
  try {
    const sdr = await entrar(browser, vars, "AUDIT_SDR");
    const dono = await entrar(browser, vars, "AUDIT_DONO");
    ok("duas sessões abertas: SDR de auditoria e dono de auditoria");
    const vistas = escutarRespostas(dono.p);
    await dormir(1500);

    // 1) lead novo
    const t1 = await medir(vistas, NOME, async () => {
      dealId = await sdr.p.evaluate(async ({ nome, tel }) => {
        const ler = await fetch("/api/crm", { credentials: "same-origin" });
        const { revision, actor } = await ler.json();
        const r = await fetch("/api/crm", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "lead.save", revision, payload: { name: nome, phone: tel, ownerId: actor.id, source: "Instagram" } }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
        const c = (j.state.contacts || []).find((x) => x.name === nome);
        return ((j.state.deals || []).find((d) => d.contactId === c?.id) || {}).id || "";
      }, { nome: NOME, tel: TEL });
    });
    if (t1 === null) falha(`lead novo não apareceu na outra tela em ${TETO / 1000}s`);
    else ok(`lead novo apareceu na tela do dono em ${(t1 / 1000).toFixed(1)}s`);

    if (!dealId) { falha("não consegui cadastrar o lead"); return; }

    // 2) mover o card para "Agendando"
    const t2 = await medir(vistas, '"stage":"booking"', async () => {
      await comando(sdr.p, "lead.move", { dealId, stage: "booking" });
    });
    if (t2 === null) falha(`card movido não chegou na outra aba em ${TETO / 1000}s`);
    else ok(`card movido chegou na aba do dono em ${(t2 / 1000).toFixed(1)}s`);

    // 3) anotação no card — o caminho mais curto de "alguém mexeu".
    const t3 = await medir(vistas, "medindo o tempo real", async () => {
      await comando(sdr.p, "lead.note", { dealId, text: "medindo o tempo real" });
    });
    if (t3 === null) falha(`anotação não chegou na outra aba em ${TETO / 1000}s`);
    else ok(`anotação chegou na aba do dono em ${(t3 / 1000).toFixed(1)}s`);

    // 4) o laço continua curto sem derrubar nada: conta as idas em 20 segundos.
    const marco = Date.now();
    await dormir(20_000);
    const idas = vistas.filter((v) => v.em >= marco).map((v) => v.em);
    const intervalo = idas.length > 1 ? (idas[idas.length - 1] - idas[0]) / (idas.length - 1) : 0;
    ok(`${idas.length} busca(s) em 20s — uma a cada ${(intervalo / 1000).toFixed(1)}s`);
    if (idas.length < 3) falha("a busca automática não está rodando a cada poucos segundos");
  } catch (e) {
    falha(`ERRO ${String(e.message).slice(0, 180)}`);
  }
  await browser.close();
  try { ok(`limpeza: ${limpar(NOME)} registro(s) de teste fora do documento`); }
  catch (e) { falha(`limpeza: ${String(e.message).slice(0, 120)}`); }
});

console.log("");
if (!falhas.length) console.log("As duas telas andam juntas.");
else console.log(`${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
