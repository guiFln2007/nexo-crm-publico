// Dispara os crons do CRM enquanto ele roda local.
//
// Trigger de cron só é executado por Worker publicado na Cloudflare. Rodando
// na máquina a configuração existe mas nada chama — então venda e DM ficam
// paradas no relay esperando alguém puxar. Este processo é esse alguém.
//
//   npm run agendador
//   node scripts/agendador.mjs
//
// Ele só chama o endpoint local; toda a lógica continua dentro do Worker.
//
// NÃO usar `/cdn-cgi/handler/scheduled`: com `assets` configurado — e a build
// do CRM configura — esse caminho não chega ao Worker e responde 500. Foi assim
// que o CRM passou 20h sem importar nada em 17/11, e de novo 13h em 18/11,
// porque a rota nova (`/api/cron`) foi criada e o agendador ficou para trás.
import { readFileSync } from "node:fs";

const BASE = process.env.NEXO_URL ?? "http://127.0.0.1:5173";

/* O token vive no .dev.vars, do lado do projeto — nunca no código nem no log. */
function tokenDoProjeto() {
  if (process.env.CRON_TOKEN) return process.env.CRON_TOKEN;
  try {
    const texto = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    for (const linha of texto.split("\n")) {
      const l = linha.trim();
      if (!l || l.startsWith("#") || !l.includes("=")) continue;
      const i = l.indexOf("=");
      if (l.slice(0, i).trim() === "CRON_TOKEN") return l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    }
  } catch { /* sem .dev.vars: cai no aviso abaixo */ }
  return "";
}

const TOKEN = tokenDoProjeto();

const ROTINAS = [
  { cron: "* * * * *", nome: "relay", aCada: 60_000 },
  // A TMB não tem webhook cadastrado ainda, então é sondagem: a cada 2 minutos
  // só a primeira página (os mais recentes), e a varredura completa a cada 15.
  { cron: "*/2 * * * *", nome: "tmb recentes", aCada: 2 * 60_000 },
  { cron: "*/15 * * * *", nome: "cakto", aCada: 15 * 60_000 },
];
// A diária roda uma vez por dia, às 09:00 UTC (06:00 de Brasília).
const DIARIA = { cron: "0 9 * * *", nome: "reconciliação", hora: 9 };

const agora = () => new Date().toISOString().slice(11, 19);
const log = (...a) => console.log(`[${agora()}]`, ...a);

// O CRM reinicia o tempo todo em dev, então uma falha isolada não é notícia.
// Mas em 04/11 ele ficou 3h fora sem ninguém perceber e uma venda esperou
// todo esse tempo no relay. Depois de CALADO_ATE falhas seguidas o agendador
// passa a reclamar, e avisa de novo quando volta.
const CALADO_ATE = 3;
let seguidas = 0, reclamou = false;

function fora(rotina, motivo) {
  seguidas++;
  if (seguidas >= CALADO_ATE && !reclamou) {
    reclamou = true;
    log(`CRM fora do ar há ${seguidas} tentativas (${rotina.nome}: ${motivo}).`);
    log(`Nada está sendo importado. Suba o CRM com: npm start`);
  }
}

function voltou() {
  if (reclamou) log(`CRM respondeu de novo depois de ${seguidas} tentativas sem resposta.`);
  seguidas = 0; reclamou = false;
}

async function disparar(rotina) {
  const url = `${BASE}/api/cron?cron=${encodeURIComponent(rotina.cron)}`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "x-nexo-cron-token": TOKEN },
      signal: AbortSignal.timeout(300_000),
    });
    if (r.status === 401 || r.status === 503) {
      // Configuração errada não é instabilidade: reclama toda vez, senão vira
      // outra pane silenciosa.
      log(`${rotina.nome}: HTTP ${r.status} — token do cron não confere. ` +
          `Confira CRON_TOKEN no .dev.vars deste projeto e reinicie o agendador.`);
      return;
    }
    if (!r.ok) { log(`${rotina.nome}: HTTP ${r.status}`); fora(rotina, `HTTP ${r.status}`); return; }
    voltou();
    // Só fala quando fez alguma coisa: log limpo é log que se lê.
    const corpo = await r.json().catch(() => null);
    const s = corpo?.saida ?? {};
    const novas = (s.cakto?.created ?? 0) + (s.tmb?.created ?? 0) + (s.processados ?? 0);
    if (novas) log(`${rotina.nome}: ${novas} novidade(s)`);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (/fetch failed|ECONNREFUSED|terminated/i.test(m)) fora(rotina, "sem resposta");
    else log(`${rotina.nome}: ${m}`);
  }
}

log(`agendador do Nexo em ${BASE}`);
if (!TOKEN) log("AVISO: sem CRON_TOKEN no .dev.vars — o CRM vai recusar todas as chamadas (401).");
log(`rotinas: ${ROTINAS.map((r) => `${r.nome} a cada ${r.aCada / 60000}min`).join(", ")}, ${DIARIA.nome} às ${DIARIA.hora}:00 UTC`);

for (const r of ROTINAS) {
  // Dispara uma vez ao subir, para não esperar o primeiro intervalo.
  void disparar(r);
  setInterval(() => void disparar(r), r.aCada);
}

// A diária: confere de hora em hora se já passou das 09:00 e ainda não rodou hoje.
let ultimoDia = null;
const checarDiaria = () => {
  const d = new Date();
  const dia = d.toISOString().slice(0, 10);
  if (d.getUTCHours() >= DIARIA.hora && ultimoDia !== dia) {
    ultimoDia = dia;
    log(`${DIARIA.nome}: disparando`);
    void disparar(DIARIA);
  }
};
checarDiaria();
setInterval(checarDiaria, 10 * 60_000);
