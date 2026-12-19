// O horário que o closer deixou aberto é o que aparece na tela dele e na do SDR?
//
// Três fontes que precisam dizer a mesma coisa:
//   1. o BANCO: `agenda_regras` (toda semana) e `agenda_excecoes` (um dia só)
//   2. a API: `/api/agenda`, que junta as duas e devolve as janelas por dia
//   3. a TELA: os blocos verdes do closer e as pílulas de horário do SDR
//
// O teste refaz a conta por fora — unir as regras do dia da semana, somar o
// que a exceção liberou, tirar o que ela bloqueou — e compara com o que a API
// respondeu. Duplicar a regra aqui é de propósito: é o que permite dizer que
// a implementação está certa, em vez de comparar o código com ele mesmo.
//
// Cobre também: fuso de Brasília, dia virando à meia-noite, horário que já
// passou e conflito com call marcada.
//
//   node scripts/teste-agenda-consistencia.mjs
//   node scripts/teste-agenda-consistencia.mjs --base=https://... --dias=14
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const DIAS = Number(arg("dias", "7"));
const LOCAL = process.argv.includes("--local");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

function d1(sql) {
  const args = [WRANGLER, "d1", "execute", LOCAL ? "DB" : "nexo-crm", "--json"];
  if (LOCAL) args.push("--local", "--persist-to", join(".wrangler", "state"), "--config", join("dist", "server", "wrangler.json"));
  else args.push("--remote");
  args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

// --- a conta, refeita por fora ---------------------------------------------
const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const hora = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Une faixas que se encostam ou se sobrepõem. */
function unir(faixas) {
  const ordenadas = [...faixas].sort((a, b) => min(a.inicio) - min(b.inicio));
  const fora = [];
  for (const f of ordenadas) {
    const ultimo = fora[fora.length - 1];
    if (ultimo && min(f.inicio) <= min(ultimo.fim)) {
      if (min(f.fim) > min(ultimo.fim)) ultimo.fim = f.fim;
    } else fora.push({ ...f });
  }
  return fora;
}
/** Tira de `base` o que `cortes` cobre. */
function subtrair(base, cortes) {
  let fora = unir(base);
  for (const c of cortes) {
    const novo = [];
    for (const f of fora) {
      const i = min(f.inicio), fi = min(f.fim), ci = min(c.inicio), cf = min(c.fim);
      if (cf <= i || ci >= fi) { novo.push(f); continue; }
      if (ci > i) novo.push({ inicio: f.inicio, fim: hora(ci) });
      if (cf < fi) novo.push({ inicio: hora(cf), fim: f.fim });
    }
    fora = novo;
  }
  return fora;
}

/** O que o banco diz que o closer tem naquele dia. */
function esperadoDoDia(regras, excecoes, membro, data) {
  const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay();
  const minhas = regras.filter((r) => r.member_id === membro && Number(r.dia) === diaSemana)
    .map((r) => ({ inicio: r.inicio, fim: r.fim }));
  const doDia = excecoes.filter((e) => e.member_id === membro && e.data === data);
  // Bloqueio do dia inteiro (sem hora) apaga tudo.
  if (doDia.some((e) => e.tipo === "bloqueado" && !e.inicio)) return [];
  const livres = doDia.filter((e) => e.tipo === "livre" && e.inicio).map((e) => ({ inicio: e.inicio, fim: e.fim }));
  const bloqueios = doDia.filter((e) => e.tipo === "bloqueado" && e.inicio).map((e) => ({ inicio: e.inicio, fim: e.fim }));
  return subtrair(unir([...minhas, ...livres]), bloqueios);
}

const igual = (a, b) => a.length === b.length
  && a.every((f, i) => f.inicio === b[i].inicio && f.fim === b[i].fim);
const mostrar = (f) => f.length ? f.map((x) => `${x.inicio}-${x.fim}`).join(" ") : "(nada)";

// --- roda -------------------------------------------------------------------
const falhas = [];
const anota = (ok, texto) => { console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const hojeBr = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const domingo = somaDias(hojeBr, -new Date(`${hojeBr}T12:00:00Z`).getUTCDay());
const ate = somaDias(domingo, DIAS - 1);

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

await comContasDeAuditoria(async (contas) => {
  // --- o banco --------------------------------------------------------------
  const doc = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id = 'main'").results[0].data);
  const closers = doc.members.filter((m) => m.active && (m.funcao === "Closer" || m.role === "Closer")
    && !String(m.email || "").startsWith("auditoria+"));
  const regras = d1("SELECT member_id, dia, inicio, fim FROM agenda_regras").results;
  const excecoes = d1(`SELECT member_id, data, tipo, inicio, fim FROM agenda_excecoes WHERE data >= '${domingo}' AND data <= '${ate}'`).results;
  console.log(`${closers.length} closer(s) reais · ${regras.length} regra(s) · ${excecoes.length} exceção(ões) no período ${domingo} a ${ate}\n`);

  const browser = await chromium.launch();
  const entrar = async (chave) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 }, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(40_000);
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(contas[chave + "_EMAIL"]);
      await c.nth(1).fill(contas[chave + "_SENHA"]);
      await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
      await p.waitForSelector(".app", { timeout: 45_000 });
    }
    await dormir(1200);
    return { ctx, p };
  };

  // --- 1. API x banco, para cada closer -------------------------------------
  console.log("BANCO x API");
  const { ctx: ctxDono, p: pDono } = await entrar("AUDIT_DONO");
  const resposta = await pDono.evaluate(async ({ de, ate }) => {
    const r = await fetch(`/api/agenda?de=${de}&ate=${ate}`, { credentials: "same-origin" });
    return r.json();
  }, { de: domingo, ate });

  for (const c of closers) {
    let certos = 0, errados = 0;
    for (let i = 0; i < DIAS; i += 1) {
      const dia = somaDias(domingo, i);
      const daApi = (resposta.janelasPorDia?.[dia]?.[c.id] ?? []).map((f) => ({ inicio: f.inicio, fim: f.fim }));
      const doBanco = esperadoDoDia(regras, excecoes, c.id, dia);
      if (igual(daApi, doBanco)) certos += 1;
      else {
        errados += 1;
        falhas.push(`${c.name} em ${dia}: banco diz "${mostrar(doBanco)}", API diz "${mostrar(daApi)}"`);
      }
    }
    anota(errados === 0, `${c.name}: ${certos}/${DIAS} dias batem com o banco`);
  }
  await ctxDono.close();

  // --- 2. API x tela do closer ----------------------------------------------
  console.log("\nAPI x TELA (o closer vendo a própria agenda)");
  {
    /* A conta de auditoria é a única cuja agenda dá para mexer sem tocar na
       de ninguém — então é nela que o teste escreve e confere. Os closers
       reais são conferidos só na leitura, acima. */
    const { ctx, p } = await entrar("AUDIT_CLOSER");
    const meuId = await p.evaluate(async () => {
      const r = await fetch("/api/agenda", { credentials: "same-origin" });
      return (await r.json()).meuId;
    });
    // Um caso de cada tipo: recorrente, exceção liberando, exceção bloqueando
    // e um horário colado na meia-noite.
    const amanha = somaDias(hojeBr, 1);
    const depois = somaDias(hojeBr, 2);
    await p.evaluate(async ({ meuId, amanha, depois }) => {
      const manda = (corpo) => fetch("/api/agenda", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      });
      await manda({ acao: "disponibilidade.aplicar", memberId: meuId, data: amanha, inicio: "09:00", fim: "12:00", ligar: true, repetir: true });
      await manda({ acao: "disponibilidade.aplicar", memberId: meuId, data: amanha, inicio: "10:00", fim: "10:30", ligar: false, repetir: false });
      await manda({ acao: "disponibilidade.aplicar", memberId: meuId, data: depois, inicio: "23:00", fim: "24:00", ligar: true, repetir: false });
    }, { meuId, amanha, depois });
    await dormir(1500);

    const daApi = await p.evaluate(async ({ de, ate }) => {
      const r = await fetch(`/api/agenda?de=${de}&ate=${ate}`, { credentials: "same-origin" });
      return (await r.json()).janelasPorDia;
    }, { de: domingo, ate });

    const regras2 = d1("SELECT member_id, dia, inicio, fim FROM agenda_regras").results;
    const exc2 = d1(`SELECT member_id, data, tipo, inicio, fim FROM agenda_excecoes WHERE data >= '${domingo}' AND data <= '${ate}'`).results;

    const casos = [
      { dia: amanha, nome: "recorrente com um buraco de exceção", espera: [{ inicio: "09:00", fim: "10:00" }, { inicio: "10:30", fim: "12:00" }] },
      { dia: depois, nome: "faixa colada na meia-noite (23:00–24:00)", espera: null },
    ];
    for (const caso of casos) {
      const api = (daApi?.[caso.dia]?.[meuId] ?? []).map((f) => ({ inicio: f.inicio, fim: f.fim }));
      const banco = esperadoDoDia(regras2, exc2, meuId, caso.dia);
      anota(igual(api, banco), `${caso.nome} em ${caso.dia}: API "${mostrar(api)}" = banco "${mostrar(banco)}"`);
      if (caso.espera) anota(igual(api, caso.espera), `  e é o que se esperava: "${mostrar(caso.espera)}"`);
    }

    // A TELA: os blocos verdes do dia precisam cobrir exatamente as janelas.
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await dormir(3000);
    const naTela = await p.evaluate((dia) => {
      const col = [...document.querySelectorAll(".cal-coluna")].find((c) =>
        c.querySelector(".cal-cabeca-dia strong")?.textContent?.trim() === String(Number(dia.slice(8))));
      if (!col) return null;
      return [...col.querySelectorAll(".cal-bloco.disponivel")].map((b) => b.getAttribute("data-hora")).filter(Boolean);
    }, amanha);
    if (naTela) {
      const esperados = [];
      for (const f of (daApi?.[amanha]?.[meuId] ?? [])) {
        for (let m = Number(f.inicio.slice(0, 2)) * 60 + Number(f.inicio.slice(3)); m < Number(f.fim.slice(0, 2)) * 60 + Number(f.fim.slice(3)); m += 30) {
          esperados.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
        }
      }
      anota(JSON.stringify(naTela.sort()) === JSON.stringify(esperados.sort()),
        `a tela do closer mostra ${naTela.length} bloco(s), a API diz ${esperados.length}`);
    } else anota(false, `não achei a coluna de ${amanha} na tela do closer`);
    await ctx.close();
  }

  // --- 3. As pílulas do SDR --------------------------------------------------
  console.log("\nAPI x PÍLULAS (o SDR escolhendo horário)");
  {
    const { ctx, p } = await entrar("AUDIT_SDR");
    await p.getByRole("button", { name: "Agenda", exact: true }).first().click();
    await dormir(2500);
    const cartoes = await p.locator(".cal-escolha-card").count();
    if (cartoes) {
      await p.locator(".cal-escolha-card").first().click();
      await dormir(2500);
    }
    const pilulas = await p.evaluate(() => [...document.querySelectorAll(".cal-slot")]
      .map((e) => e.getAttribute("aria-label")));
    const dados = await p.evaluate(async ({ de, ate }) => {
      const r = await fetch(`/api/agenda?de=${de}&ate=${ate}`, { credentials: "same-origin" });
      return r.json();
    }, { de: domingo, ate });

    /* Toda pílula precisa: (a) cair dentro de uma janela do closer, (b) estar
       no futuro, (c) não bater em call marcada. */
    const agora = Date.now();
    let fora = 0, passado = 0, batendo = 0;
    for (const rotulo of pilulas) {
      const m = /Marcar call (\d{2})\/(\d{2}) (\d{2}:\d{2})/.exec(rotulo || "");
      if (!m) continue;
      const dia = `${new Date().getFullYear()}-${m[2]}-${m[1]}`;
      const janelas = Object.values(dados.janelasPorDia?.[dia] ?? {}).flat();
      const dentro = janelas.some((f) => min(m[3]) >= min(f.inicio) && min(m[3]) + 60 <= min(f.fim));
      if (!dentro) fora += 1;
      const instante = Date.parse(`${dia}T${m[3]}:00.000Z`) + 3 * 3_600_000;
      if (instante < agora) passado += 1;
      /* A CALL É DE UM CLOSER, NÃO DO HORÁRIO.
         Isto comparava a pílula com `ocupacao` inteira, sem olhar `ownerId`, e
         passava porque a grade comercial de antes quase nunca deixava um
         closer livre no horário da call de outro. Desde que todo closer nasce
         com 24h nos sete dias (08/12) as agendas se sobrepõem, e aí oferecer
         as 14h com o Caio enquanto o Mateus está em call é o comportamento
         CERTO — era o teste que acusava defeito onde não havia.
         A pílula é legítima se existe ALGUM closer com o horário dentro da
         janela dele e SEM call nele. O rótulo da tela não diz de quem é a
         pílula (de propósito: de quem é a call do outro SDR não é informação
         dele), então a conta é por existência. */
      const temQuemAtenda = Object.entries(dados.janelasPorDia?.[dia] ?? {}).some(([closerId, faixas]) => {
        const cabe = (faixas ?? []).some((f) => min(m[3]) >= min(f.inicio) && min(m[3]) + 60 <= min(f.fim));
        if (!cabe) return false;
        return !(dados.ocupacao ?? []).some((o) => {
          if (o.ownerId !== closerId) return false;
          const i0 = Date.parse(o.start), f0 = i0 + o.duration * 60_000;
          return instante < f0 && instante + 60 * 60_000 > i0;
        });
      });
      if (!temQuemAtenda) batendo += 1;
    }
    anota(pilulas.length > 0, `${pilulas.length} pílula(s) na tela do SDR`);
    anota(fora === 0, `toda pílula cabe inteira numa janela do closer (${fora} fora)`);
    anota(passado === 0, `nenhuma pílula no passado (${passado})`);
    anota(batendo === 0, `toda pílula tem um closer livre para atender (${batendo} sem ninguém)`);
    await ctx.close();
  }

  await browser.close();
}, { local: LOCAL });

console.log("");
if (!falhas.length) console.log("banco, API e tela dizem a mesma coisa.");
else { console.log(`${falhas.length} divergência(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
