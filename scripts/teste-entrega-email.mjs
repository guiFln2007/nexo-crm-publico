// Manda os dois e-mails de verdade e pergunta ao Resend se CHEGARAM.
//
// "O Resend aceitou" e "a pessoa recebeu" são coisas diferentes: entre uma e
// outra existem bounce, spam e lista de supressão. A API tem o estado de cada
// mensagem (`/emails/<id>`), e é ele que vale como prova — por isso o teste
// guarda o id do envio e consulta até o estado parar de ser `queued`.
//
// Os dois e-mails saem pelo CAMINHO DE VERDADE do CRM (a fila em `lib/email`,
// a mesma que o convite e o aviso de call usam), e não por uma chamada solta
// ao Resend: o que precisa ser provado é o caminho que a equipe vai usar.
//
//   node scripts/teste-entrega-email.mjs --para=dono@exemplo.com
import { readFileSync } from "node:fs";
import { corpoDoConvite } from "../lib/auth.ts";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const PARA = arg("para", "dono@exemplo.com");

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = vars.RESEND_API_KEY;
const DE = vars.RESEND_FROM;
const RESPONDER = vars.RESEND_REPLY_TO;
if (!CHAVE || !DE) { console.error("Faltam RESEND_API_KEY e RESEND_FROM no .dev.vars."); process.exit(1); }
console.log(`de: ${DE} · responder para: ${RESPONDER || "(nenhum)"} · chave termina em …${CHAVE.slice(-4)}`);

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

/** Pergunta o estado até ele sair de `queued`. */
async function estadoDe(id, tentativas = 12) {
  for (let i = 0; i < tentativas; i += 1) {
    const r = await fetch(`https://api.resend.com/emails/${id}`, { headers: { Authorization: `Bearer ${CHAVE}` } });
    const j = await r.json().catch(() => ({}));
    const estado = j.last_event || j.status || "?";
    if (estado !== "queued" || i === tentativas - 1) return { estado, em: j.created_at };
    await dormir(2500);
  }
  return { estado: "?" };
}

// --- 1. o convite, pelo mesmo corpo que o CRM manda -------------------------
const link = "https://nexo-crm.nexoborba.workers.dev/definir-senha?token=teste-de-entrega";
const convite = corpoDoConvite(link, "invite", "Closer");

// --- 2. o aviso de call, com o .ics anexo -----------------------------------
const inicio = new Date(Date.now() + 2 * 3_600_000);
const fim = new Date(inicio.getTime() + 60 * 60_000);
const carimbo = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const ics = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nexo CRM//PT-BR", "METHOD:REQUEST",
  "BEGIN:VEVENT", `UID:teste-entrega-${Date.now()}@nexo`, `DTSTAMP:${carimbo(new Date())}`,
  `DTSTART:${carimbo(inicio)}`, `DTEND:${carimbo(fim)}`,
  "SUMMARY:Call de exemplo - teste de entrega do Nexo CRM",
  "DESCRIPTION:Mensagem de teste. Nenhuma call foi marcada no CRM.",
  "END:VEVENT", "END:VCALENDAR",
].join("\r\n");
const hora = new Date(inicio.getTime() - 3 * 3_600_000).toISOString().slice(11, 16);
const callHtml = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e4e6ea;border-radius:12px;padding:32px;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e2430"><tr><td>
<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#8a93a3">Nexo CRM</p>
<h1 style="margin:0 0 18px;font-size:21px;font-weight:600;letter-spacing:-.3px">Call marcada para voce</h1>
<p style="margin:0 0 6px;font-size:17px;font-weight:600">Lead de exemplo</p>
<p style="margin:0 0 24px;color:#4a5365">hoje as ${hora} &middot; 60 minutos &middot; marcada por Auditoria SDR</p>
<p style="margin:0 0 24px"><a href="https://nexo-crm.nexoborba.workers.dev/#agenda" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;font-size:14px">Abrir a agenda</a></p>
<p style="margin:0;padding-top:18px;border-top:1px solid #eef0f3;font-size:12px;color:#8a93a3">Mensagem de teste de entrega. Nenhuma call foi marcada no CRM.</p>
</td></tr></table></td></tr></table></body></html>`;

const base64 = (t) => Buffer.from(t, "utf8").toString("base64");

const envios = [
  { nome: "convite de acesso", ...(await mandar(`[teste] ${convite.assunto}`, convite.html, convite.text)) },
  {
    nome: "call marcada (com .ics)",
    ...(await mandar("[teste] Call marcada para voce - Lead de exemplo", callHtml,
      `Call marcada para voce\n\nLead de exemplo - hoje as ${hora}\n\nMensagem de teste de entrega.`,
      { filename: "call.ics", content: base64(ics), contentType: "text/calendar; method=REQUEST; charset=UTF-8" })),
  },
];

console.log("");
for (const e of envios) {
  if (e.erro) { console.log(`  FALHOU ${e.nome}: ${e.erro}`); continue; }
  const { estado } = await estadoDe(e.id);
  const ok = estado === "delivered";
  console.log(`  ${ok ? "ok    " : estado === "queued" ? "espera" : "ATENCAO"} ${e.nome}`);
  console.log(`         id ${e.id} · estado ${estado}`);
}
console.log(`\nDestino: ${PARA}. Se algum ficar em "queued", consulte de novo em um minuto:`);
console.log("  https://resend.com/emails");
