// Entrega no CRM local os eventos que estão parados no relay.
//
// O cron do Worker local parou de responder (HTTP 500 em /cdn-cgi/handler/
// scheduled desde 17/11 05:49), então ninguém puxa a fila. Enquanto o cron
// não volta, este script faz o mesmo caminho por fora: pega o evento no
// relay, assina o corpo com o segredo da plataforma e entrega no endpoint de
// webhook do CRM, que valida a assinatura como se tivesse vindo da Meta.
//
// Só confirma no relay (apagando de lá) o que o CRM aceitou. Nada de conteúdo
// de mensagem é impresso: só plataforma, id e status.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../", import.meta.url));
const CRM = process.env.NEXO_URL ?? "http://127.0.0.1:5173";
const SO = process.argv[2] ?? "meta";

const vars = Object.fromEntries(
  readFileSync(new URL(".dev.vars", new URL("../", import.meta.url)), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trimStart().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);

const relay = vars.RELAY_URL.replace(/\/+$/, "");
const cabecalhoRelay = { "x-nexo-crm-token": vars.RELAY_TOKEN };

const r = await fetch(`${relay}/api/fila?limite=100`, { headers: cabecalhoRelay });
if (!r.ok) { console.error("relay respondeu", r.status); process.exit(1); }
const { eventos } = await r.json();

const alvo = eventos.filter((e) => SO === "tudo" || e.plataforma === SO);
console.log(`fila: ${eventos.length} evento(s), ${alvo.length} para entregar (${SO})`);

const confirmados = [];
for (const ev of alvo) {
  const corpo = JSON.stringify(ev.corpo);
  const headers = { "content-type": "application/json" };

  if (ev.plataforma === "meta") {
    headers["x-hub-signature-256"] = "sha256=" + createHmac("sha256", vars.META_APP_SECRET).update(corpo, "utf8").digest("hex");
  } else if (ev.plataforma === "cakto") {
    // A Cakto assina "{timestamp}.{corpo}" e o CRM recusa entrega com mais de
    // 5 minutos, então o carimbo é o de agora, não o do evento original.
    const ts = Math.floor(Date.now() / 1000).toString();
    headers["x-cakto-timestamp"] = ts;
    headers["x-cakto-signature"] = "v1=" + createHmac("sha256", vars.CAKTO_WEBHOOK_SECRET).update(`${ts}.${corpo}`, "utf8").digest("hex");
  } else if (ev.plataforma === "tmb") {
    headers["x-nexo-tmb-token"] = vars.TMB_WEBHOOK_TOKEN;
  } else {
    console.log(`  ${ev.plataforma} ${ev.eventoId}: sem como assinar, pulado`);
    continue;
  }

  try {
    const resp = await fetch(`${CRM}/api/webhooks/${ev.plataforma}`, { method: "POST", headers, body: corpo });
    const saida = await resp.json().catch(() => ({}));
    const aceito = resp.ok && saida.error === undefined;
    console.log(`  ${ev.plataforma} ${String(ev.eventoId).slice(0, 14)}… -> ${resp.status} ${aceito ? "ok" : JSON.stringify(saida).slice(0, 120)}`);
    if (aceito) confirmados.push(ev.caminho);
  } catch (e) {
    console.log(`  ${ev.plataforma} ${String(ev.eventoId).slice(0, 14)}… -> falhou: ${e.message}`);
  }
}

if (confirmados.length && process.env.CONFIRMAR === "1") {
  const c = await fetch(`${relay}/api/fila`, {
    method: "POST",
    headers: { ...cabecalhoRelay, "content-type": "application/json" },
    body: JSON.stringify({ caminhos: confirmados }),
  });
  console.log("confirmados no relay:", (await c.json()).apagados);
} else if (confirmados.length) {
  console.log(`${confirmados.length} aceitos pelo CRM, ainda na fila do relay (rode com CONFIRMAR=1 para apagar)`);
}
