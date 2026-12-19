// A simulação dos três e-mails da call, com dados inventados.
//
// Serve para OLHAR o e-mail: no Gmail do computador e do celular, no modo
// claro e no escuro, antes de a equipe receber o primeiro de verdade. Os dados
// são fictícios de propósito — lead "Matheus Silva", closer Closer Sênior, SDR
// Kaio — e o destinatário é quem passar em `--para`, nunca o endereço real do
// closer: simulação que chega na caixa de quem trabalha com o CRM vira call
// fantasma na cabeça de alguém.
//
// Os corpos saem das MESMAS funções que o CRM usa (`montarEmailDaCall` e
// `corpoDoLembrete`). O que não passa pelo caminho de verdade é só a fila: o
// envio é direto no Resend, porque a fila mora no D1 do Worker.
//
//   npx tsx scripts/simular-emails-call.mjs --para=dono@exemplo.com
import { readFileSync } from "node:fs";
import { montarEmailDaCall } from "../lib/email-call.ts";
import { corpoDoLembrete } from "../lib/email-lembrete.ts";
// A duração vem da MESMA constante que a tela usa. Ela estava escrita 45 aqui
// e o e-mail da simulação dizia "45 minutos" para uma call que o CRM marca de
// uma hora — o número que o closer leria no celular não era o da call dele.
import { DURACAO_CALL } from "../lib/agenda.ts";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const PARA = arg("para", "dono@exemplo.com");
const HOST = arg("host", "nexo-crm.nexoborba.workers.dev");

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = vars.RESEND_API_KEY, DE = vars.RESEND_FROM, RESPONDER = vars.RESEND_REPLY_TO;
if (!CHAVE || !DE) { console.error("Faltam RESEND_API_KEY e RESEND_FROM no .dev.vars."); process.exit(1); }
console.log(`para: ${PARA} · de: ${DE} · chave …${CHAVE.slice(-4)}\n`);

// --- o cenário inventado ----------------------------------------------------
const INICIO = "2026-11-26T18:00:00.000Z"; // quarta, 26/11, 15:00 em Brasília

const closer = { id: "caio", name: "Closer Sênior", email: PARA, role: "Closer", funcao: "Closer", active: true };
const sdr = { id: "kaio", name: "SDR Sênior", email: "sdr.senior@mail.exemplo.com.br", role: "SDR", funcao: "SDR", active: true };
const contato = {
  id: "c-sim", name: "Matheus Silva", company: "", email: "closer2.alt@exemplo.com",
  phone: "(11) 98877-6655", instagram: "@matheus.silva",
};
const deal = {
  id: "d-sim", contactId: "c-sim", stage: "scheduled", project: "Mentoria AdsBorba",
  product: "Mentoria AdsBorba", source: "Instagram", funnelId: "f-sim",
  sdrId: "kaio", closerId: "caio", value: 0, tags: [], history: [], attachments: [], fields: {},
  notes: "Fatura 18k/mês com loja de suplemento e trava no criativo. Já tentou rodar sozinho duas vezes.",
  prequal: { caixa: "5K+", urgencia: "alta", conhecimento: "medio", experiencia: "tentou", borba: "acompanha" },
};
const meeting = {
  id: "m-sim", title: "Call AdsBorba", dealId: "d-sim", ownerId: "caio",
  start: INICIO, duration: DURACAO_CALL, status: "Agendada", link: "https://meet.google.com/abc-defg-hij",
  notes: "Entender o funil atual, mostrar o mapa de escala e fechar na Mentoria 8.0.",
};
const state = {
  settings: { timezone: "America/Sao_Paulo" },
  funnels: [{ id: "f-sim", name: "Story com formulário" }],
  members: [closer, sdr], contacts: [contato], deals: [deal], meetings: [meeting],
};

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function mandar(assunto, html, texto, anexo) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: DE, to: [PARA], subject: assunto, html, text: texto,
      ...(RESPONDER ? { reply_to: RESPONDER } : {}),
      ...(anexo ? { attachments: [anexo] } : {}),
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { erro: `${r.status} ${j.message || j.name || ""}` };
  return { id: j.id };
}

/** Pergunta o estado até sair de `queued`: aceito e entregue não são a mesma coisa. */
async function estadoDe(id, tentativas = 14) {
  for (let i = 0; i < tentativas; i += 1) {
    const r = await fetch(`https://api.resend.com/emails/${id}`, { headers: { Authorization: `Bearer ${CHAVE}` } });
    const j = await r.json().catch(() => ({}));
    const estado = j.last_event || j.status || "?";
    if (estado !== "queued" || i === tentativas - 1) return estado;
    await dormir(2500);
  }
  return "?";
}

const base64 = (texto) => Buffer.from(texto, "utf8").toString("base64");
const anexoDa = (ics, metodo) => ({
  filename: "call.ics", content: base64(ics),
  content_type: `text/calendar; method=${metodo}; charset=UTF-8`,
});

const enviados = [];

// 1. call marcada
{
  const e = montarEmailDaCall({ state, meeting, deal, contato, closer, sdr, tipo: "marcada", host: HOST, sequencia: 0 });
  const r = await mandar(e.assunto, e.html, e.texto, anexoDa(e.ics, "REQUEST"));
  enviados.push({ o: "call marcada", assunto: e.assunto, ...r });
}

// 2. lembrete de 30 minutos, com o mesmo bilhete que a call deixa no banco
{
  const l = {
    meetingId: meeting.id, start: INICIO, duracao: meeting.duration,
    closerEmail: PARA, closerNome: closer.name, leadNome: contato.name, sdrNome: sdr.name,
    leadTelefone: contato.phone, leadInstagram: contato.instagram,
    dealId: deal.id, link: meeting.link,
  };
  const c = corpoDoLembrete(l, HOST);
  const r = await mandar(c.assunto, c.html, c.texto);
  enviados.push({ o: "lembrete 30 min", assunto: c.assunto, ...r });
}

// 3. cancelada, com motivo
{
  const e = montarEmailDaCall({
    state, meeting: { ...meeting, status: "Cancelada" }, deal, contato, closer, sdr,
    tipo: "cancelada", host: HOST, sequencia: 1,
    motivo: "O lead pediu para remarcar: viagem de trabalho em cima do horário.",
  });
  const r = await mandar(e.assunto, e.html, e.texto, anexoDa(e.ics, "CANCEL"));
  enviados.push({ o: "call cancelada", assunto: e.assunto, ...r });
}

for (const e of enviados) {
  if (e.erro) { console.log(`${e.o}: ERRO ${e.erro}`); continue; }
  const estado = await estadoDe(e.id);
  console.log(`${e.o}\n  id      ${e.id}\n  estado  ${estado}\n  assunto ${e.assunto}`);
}
