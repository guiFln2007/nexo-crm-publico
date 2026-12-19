// Cada papel vê na Agenda exatamente o que é dele — nem mais, nem menos.
//
// A rota passou a montar a resposta a partir de um recorte do documento, em
// vez de clonar o estado inteiro e filtrar. A regra é a mesma função de
// sempre (`veLead`), mas "é a mesma função" não é prova: prova é entrar com
// cada papel e conferir o que a API devolve.
//
// O que se exige de cada um:
//   closer  → vê as calls marcadas PARA ELE; não vê as de outro closer
//   SDR     → vê as calls dos leads DELE; não vê as de outro SDR
//   dono    → vê todas
//   todos   → veem a OCUPAÇÃO dos closers (bloco de tempo, sem nome de lead)
//
// O teste PREPARA o que precisa: dois leads de auditoria com uma call cada,
// que vão para a lixeira no fim. Sem isso ele passaria por vacuidade.
//
//   node scripts/teste-isolamento-agenda.mjs --base=https://...
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const domingo = new Date(Date.parse(`${hoje}T12:00:00Z`) - new Date(`${hoje}T12:00:00Z`).getUTCDay() * 86_400_000).toISOString().slice(0, 10);
const sabado = new Date(Date.parse(`${domingo}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);

const PAPEIS = [
  { chave: "AUDIT_DONO", nome: "dono" },
  { chave: "AUDIT_SDR", nome: "sdr" },
  { chave: "AUDIT_SDR2", nome: "sdr2" },
  { chave: "AUDIT_CLOSER", nome: "closer" },
  { chave: "AUDIT_CLOSER2", nome: "closer2" },
];

const falhas = [];
const visto = {};
const browser = await chromium.launch();

/**
 * Entra, roda uma função na página e sai.
 *
 * Cada papel precisa da própria sessão: é a sessão que define o que a API
 * devolve, e misturar duas num contexto só invalidaria o teste inteiro.
 */
async function comoPapel(chave, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40_000);
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
  if (!(await p.locator(".app").count())) {
    const c = p.locator(".boot input");
    await c.nth(0).fill(vars[chave + "_EMAIL"]);
    await c.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 45_000 });
  }
  await dormir(1200);
  const r = await fn(p);
  await ctx.close();
  return r;
}

/* O PREPARO.
   Sem call nenhuma no período, "cada um vê só o que é seu" passa por
   vacuidade — e um teste que passa sem ter o que comparar é pior do que não
   existir. Então cada SDR cadastra um lead e marca uma call com um closer
   diferente; no fim os dois leads vão para a lixeira. */
const MARCA = `ISO-${new Date().toISOString().slice(11, 16).replace(":", "")}`;
const criados = [];
async function prepararPar(chaveSdr, nomeCloser, etiqueta) {
  return comoPapel(chaveSdr, async (p) => p.evaluate(async ({ nomeCloser, etiqueta, MARCA }) => {
    const ler = async () => {
      const r = await fetch("/api/crm?demo=0", { credentials: "same-origin", cache: "no-store" });
      return r.json();
    };
    const mandar = async (type, payload, revision) => {
      const r = await fetch("/api/crm?demo=0", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, payload, revision }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "falhou");
      return j;
    };
    let estado = await ler();
    const closer = estado.state.members.find((m) => m.name === nomeCloser);
    if (!closer) return { erro: `closer ${nomeCloser} não visível para este SDR` };

    /* Rodada anterior que não terminou a limpeza deixa a call no horário e o
       preparo morre com "este responsável já tem uma reunião nesse horário".
       Então cada SDR primeiro recolhe o que ele mesmo deixou para trás. */
    for (const d of estado.state.deals) {
      const c = estado.state.contacts.find((x) => x.id === d.contactId);
      if (!c || !/^Lead da auditoria .* ISO-/.test(c.name || "")) continue;
      try {
        const r = await mandar("lead.lixeira", { dealId: d.id }, estado.revision);
        estado = { ...estado, revision: r.revision, state: r.state };
      } catch { /* já estava na lixeira, ou não é deste SDR */ }
    }

    const nome = `Lead da auditoria ${etiqueta} ${MARCA}`;
    let r = await mandar("lead.save", {
      name: nome, phone: `1199${Math.floor(Math.random() * 900000 + 100000)}`,
      source: "Instagram", stage: "conversation",
    }, estado.revision);
    const deal = r.state.deals.find((d) => {
      const c = r.state.contacts.find((x) => x.id === d.contactId);
      return c && c.name === nome;
    });
    if (!deal) return { erro: "o lead não apareceu depois de criado" };

    // Amanhã às 10h de Brasília (13h UTC): horário futuro, como a regra exige.
    /* Procura um horário livre em vez de sortear um.
       Mandar o lead para a lixeira NÃO cancela a reunião dele, então as calls
       das rodadas anteriores continuam ocupando o closer — e o CRM recusa,
       com razão, marcar duas em cima da outra. O teste respeita a regra: vai
       tentando até achar um buraco. */
    let marcou = false, ultimoErro = "";
    for (let dia = 1; dia <= 3 && !marcou; dia += 1) {
      const data = new Date(Date.now() + dia * 86_400_000).toISOString().slice(0, 10);
      for (let hora = 12; hora <= 21 && !marcou; hora += 1) {
        try {
          r = await mandar("meeting.save", {
            dealId: deal.id, ownerId: closer.id,
            start: `${data}T${String(hora).padStart(2, "0")}:00:00.000Z`,
            duration: 30, notes: "teste de isolamento",
          }, r.revision);
          marcou = true;
        } catch (e) {
          ultimoErro = e.message;
          if (!/já tem uma reunião/.test(ultimoErro)) throw e;
          // A revisão não avança quando o comando é recusado; reler garante
          // que a próxima tentativa parte do estado certo.
          const atual = await ler();
          r = { ...r, revision: atual.revision, state: atual.state };
        }
      }
    }
    if (!marcou) return { erro: `não achei horário livre para ${nomeCloser}: ${ultimoErro}` };
    return { dealId: deal.id, nome, closer: closer.name };
  }, { nomeCloser, etiqueta, MARCA }));
}

console.log("preparando um par de calls para ter o que isolar...");
for (const [chave, closer, etiqueta] of [["AUDIT_SDR", "Auditoria Closer", "A"], ["AUDIT_SDR2", "Auditoria Closer Dois", "B"]]) {
  try {
    const feito = await prepararPar(chave, closer, etiqueta);
    if (feito?.erro) falhas.push(`preparo ${etiqueta}: ${feito.erro}`);
    else { criados.push({ ...feito, chave }); console.log(`  ${etiqueta}: "${feito.nome}" com ${feito.closer}`); }
  } catch (e) { falhas.push(`preparo ${etiqueta}: ${e.message.slice(0, 120)}`); }
}
console.log("");

for (const papel of PAPEIS) {
  if (!vars[papel.chave + "_EMAIL"]) { falhas.push(`${papel.nome}: sem conta no .dev.vars`); continue; }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(40_000);
  try {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars[papel.chave + "_EMAIL"]);
      await c.nth(1).fill(vars[papel.chave + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await dormir(1200);

    const t0 = Date.now();
    const r = await p.evaluate(async ({ de, ate }) => {
      const res = await fetch(`/api/agenda?de=${de}&ate=${ate}`, { credentials: "same-origin" });
      const j = await res.json();
      return {
        status: res.status,
        closers: (j.closers || []).map((c) => c.nome),
        calls: (j.calls || []).map((c) => ({ titulo: c.titulo, closerId: c.closerId, start: c.start })),
        ocupacao: (j.ocupacao || []).length,
        souDono: j.souDono, souCloser: j.souCloser, meuId: j.meuId,
        // O que NÃO pode vir: dado de lead dentro da ocupação.
        ocupacaoComLead: (j.ocupacao || []).some((o) => o.dealId || o.titulo || o.nome),
        campos: Object.keys(j),
      };
    }, { de: domingo, ate: sabado });
    const ms = Date.now() - t0;

    visto[papel.nome] = r;
    console.log(`${papel.nome.padEnd(8)} ${r.status} em ${ms}ms · ${r.calls.length} call(s) · ocupação ${r.ocupacao} · dono:${r.souDono} closer:${r.souCloser}`);
    if (r.status !== 200) falhas.push(`${papel.nome}: a API respondeu ${r.status}`);
    if (r.ocupacaoComLead) falhas.push(`${papel.nome}: a ocupação veio com dado de lead`);
    for (const c of r.calls) if (!c.titulo) falhas.push(`${papel.nome}: call sem título`);
  } catch (e) {
    falhas.push(`${papel.nome}: ERRO ${e.message.slice(0, 120)}`);
  }
  await ctx.close();
}
// --- o que cada um pode ver -------------------------------------------------
/* A conta "dono" da auditoria é Administrador no documento, mas NÃO é dona do
   workspace (dono é quem tem papel admin na tabela `users`). Então ela
   enxerga como qualquer pessoa da equipe: só os leads dela. Por isso a
   comparação aqui é entre os PARES, e não contra um suposto total. */
const temA = (r) => r.calls.some((c) => /auditoria A /.test(c.titulo));
const temB = (r) => r.calls.some((c) => /auditoria B /.test(c.titulo));
const exigir = (cond, texto) => { if (!cond) falhas.push(texto); };

if (criados.length === 2) {
  exigir(temA(visto.sdr), "sdr: não vê a call do lead que ele mesmo cadastrou");
  exigir(!temB(visto.sdr), "sdr: VÊ a call do lead do outro SDR");
  exigir(temB(visto.sdr2), "sdr2: não vê a call do lead que ele mesmo cadastrou");
  exigir(!temA(visto.sdr2), "sdr2: VÊ a call do lead do outro SDR");

  exigir(temA(visto.closer), "closer: não vê a call marcada para ele");
  exigir(!temB(visto.closer), "closer: VÊ a call marcada para o outro closer");
  exigir(temB(visto.closer2), "closer2: não vê a call marcada para ele");
  exigir(!temA(visto.closer2), "closer2: VÊ a call marcada para o outro closer");

  /* A ocupação é de propósito compartilhada: quem marca call precisa saber
     que o horário do colega está tomado. O que ela não pode carregar é dado
     do lead — isso já foi conferido acima, campo a campo. */
  for (const [nome, r] of Object.entries(visto)) {
    exigir(r.ocupacao >= 2, `${nome}: não enxerga a ocupação dos closers (${r.ocupacao})`);
  }

  // Cada um com a sua, e uma só.
  exigir(visto.closer.calls.every((c) => c.closerId === visto.closer.meuId),
    "closer: recebeu call de outro dono na lista dele");
  exigir(visto.closer2.calls.every((c) => c.closerId === visto.closer2.meuId),
    "closer2: recebeu call de outro dono na lista dele");
} else {
  falhas.push("o preparo não criou os dois pares: sem eles o isolamento não foi testado de verdade");
}

// --- limpeza ---------------------------------------------------------------
for (const c of criados) {
  try {
    await comoPapel(c.chave, async (p) => p.evaluate(async (dealId) => {
      const r0 = await fetch("/api/crm?demo=0", { credentials: "same-origin", cache: "no-store" });
      const estado = await r0.json();
      await fetch("/api/crm?demo=0", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "lead.lixeira", payload: { dealId }, revision: estado.revision }),
      });
    }, c.dealId));
    console.log(`limpo: ${c.nome}`);
  } catch (e) { console.log(`AVISO: não consegui limpar ${c.nome} — ${e.message.slice(0, 80)}`); }
}

await browser.close();

console.log("");
if (!falhas.length) console.log("isolamento mantido: cada papel vê só o que é dele, e a ocupação continua sem dado de lead.");
else for (const f of falhas) console.log(`FALHOU ${f}`);
process.exit(falhas.length ? 1 : 0);
