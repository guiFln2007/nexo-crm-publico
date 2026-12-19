// O corpo do lembrete de 30 minutos.
//
// Mora separado de `lembretes.ts` por um motivo prático: aquele módulo fala com
// o D1, e este só monta texto. Assim o corpo pode ser montado fora do Worker —
// pelo script que manda a simulação para o Gmail, por exemplo — sem arrastar o
// banco atrás.
//
// A duração da call tem UMA fonte, `DURACAO_CALL`. O bilhete guarda o número
// da call, e quando ele falta o corpo cai no padrão — nunca num número
// inventado aqui. Em 27/11 a simulação mostrava 45 minutos porque cada ponto
// do código tinha o seu palpite (30 aqui, 45 no script, 60 na tela).
import { DURACAO_CALL } from "./agenda";

export type Lembrete = {
  meetingId: string;
  start: string;
  duracao: number;
  closerEmail: string;
  closerNome: string;
  leadNome: string;
  sdrNome: string | null;
  /* O que o closer precisa ter na mão meia hora antes. Fica no bilhete, e não
     no documento do CRM, porque o cron de um minuto NÃO pode ler meio
     megabyte para descobrir que não há call nenhuma. */
  leadTelefone?: string | null;
  leadInstagram?: string | null;
  dealId?: string | null;
  link?: string | null;
  /** Quem marcou. Recebe o marco de 30 minutos no aparelho, junto com o closer. */
  sdrEmail?: string | null;
};

const dois = (n: number) => String(n).padStart(2, "0");
/** "14:30", em Brasília. */
export function hora(iso: string) {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000);
  return `${dois(d.getUTCHours())}:${dois(d.getUTCMinutes())}`;
}

const DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const esc = (t: string) => String(t ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));

/** Só dígitos, com o 55 na frente: é o que o `wa.me` aceita. */
function paraWhatsapp(telefone: string) {
  const d = String(telefone ?? "").replace(/\D/g, "");
  if (d.length < 10) return "";
  return d.startsWith("55") ? d : `55${d}`;
}

/**
 * O lembrete.
 *
 * Tem o mesmo desenho do e-mail de "call marcada", e isso é de propósito: é a
 * mesma call, e quem recebe os dois numa manhã não deve precisar reler para
 * saber do que se trata. A diferença é a urgência — aqui o horário é o
 * assunto, e o atalho do WhatsApp vem antes de tudo, porque em meia hora o que
 * o closer vai fazer é chamar o lead.
 */
export function corpoDoLembrete(l: Lembrete, host: string) {
  const quando = hora(l.start);
  const d = new Date(Date.parse(l.start) - 3 * 3_600_000);
  const duracao = l.duracao || DURACAO_CALL;
  const fimTexto = hora(new Date(Date.parse(l.start) + duracao * 60_000).toISOString());
  const assunto = `Call em 30 minutos: ${l.leadNome}, ${quando}`;
  const linha = `${l.leadNome} · ${quando} · ${duracao} min${l.sdrNome ? ` · marcada por ${l.sdrNome}` : ""}`;
  const agenda = `https://${host}/#agenda`;
  const card = l.dealId ? `https://${host}/?lead=${encodeURIComponent(l.dealId)}` : "";
  const zap = paraWhatsapp(l.leadTelefone || "");
  const insta = String(l.leadInstagram ?? "").replace(/^@/, "");

  const botao = (href: string, texto: string, fundo: string, cor = "#ffffff") =>
    `<a href="${esc(href)}" style="display:inline-block;background:${fundo};color:${cor};text-decoration:none;`
    + `padding:13px 20px;border-radius:9px;font-weight:600;font-size:14px;line-height:1;margin:0 8px 8px 0">${esc(texto)}</a>`;
  const item = (rotulo: string, valor: string) =>
    `<tr><td style="padding:9px 0;color:#7c8698;font-size:12px;width:132px;vertical-align:top">${esc(rotulo)}</td>`
    + `<td style="padding:9px 0;font-size:14px;color:#1e2430">${valor}</td></tr>`;

  const corpo = [
    l.leadTelefone ? item("Telefone",
      `${esc(l.leadTelefone)}${zap ? ` &nbsp;<a href="https://wa.me/${zap}" style="color:#1f9d55;text-decoration:none;font-weight:600">Chamar no WhatsApp</a>` : ""}`) : "",
    insta ? item("Instagram", `<a href="https://instagram.com/${esc(insta)}" style="color:#2f6bff;text-decoration:none">@${esc(insta)}</a>`) : "",
    l.link ? item("Link da call", `<a href="${esc(l.link)}" style="color:#2f6bff;text-decoration:none;word-break:break-all">${esc(l.link)}</a>`) : "",
    item("Marcada por", esc(l.sdrNome || "AXO CRM")),
  ].filter(Boolean).join("");

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(assunto)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f7;color-scheme:light only">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(l.leadNome)} às ${quando} · faltam 30 minutos</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f7;padding:28px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6ec;border-radius:16px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif">

<tr><td style="padding:20px 26px 0">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="width:34px;height:34px;background:#4a63ff;border-radius:10px;text-align:center;vertical-align:middle;color:#ffffff;font-size:19px;font-weight:700;line-height:34px">n</td>
    <td style="padding-left:10px;font-size:15px;font-weight:700;color:#1e2430;letter-spacing:-.2px">nexo <span style="font-weight:500;color:#7c8698">crm</span></td>
  </tr></table>
</td></tr>

<tr><td style="padding:18px 26px 0">
  <p style="margin:0 0 4px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#c2541f">Faltam 30 minutos</p>
  <h1 style="margin:0;font-size:23px;font-weight:700;letter-spacing:-.5px;color:#1e2430">${esc(l.leadNome)}</h1>
</td></tr>

<tr><td style="padding:16px 26px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff5ec;border-radius:12px">
    <tr><td style="padding:16px 18px">
      <p style="margin:0;font-size:13px;color:#4a5365">${DIAS_CURTOS[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}</p>
      <p style="margin:4px 0 0;font-size:27px;font-weight:700;letter-spacing:-.8px;color:#c2541f">${quando} às ${fimTexto}</p>
      <p style="margin:4px 0 0;font-size:12px;color:#7c8698">${duracao} minutos · horário de Brasília</p>
    </td></tr>
  </table>
</td></tr>

<tr><td style="padding:16px 26px 0">
  <p style="margin:0;font-size:14px;line-height:1.65;color:#4a5365">Sua call começa em 30 minutos.</p>
</td></tr>

<tr><td style="padding:6px 26px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${corpo}</table>
</td></tr>

<tr><td style="padding:20px 26px 0">
  ${zap ? botao(`https://wa.me/${zap}`, "Chamar no WhatsApp", "#1f9d55") : ""}
  ${card ? botao(card, "Abrir o card do lead", "#2f6bff") : ""}
  ${botao(agenda, "Ver na agenda", "#eef0f4", "#1e2430")}
</td></tr>

<tr><td style="padding:10px 26px 24px">
  <p style="margin:12px 0 0;padding-top:15px;border-top:1px solid #eef0f3;font-size:12px;line-height:1.7;color:#8a93a3">
    Este aviso sai uma vez por call, meia hora antes.
  </p>
</td></tr>

</table></td></tr></table></body></html>`;

  const texto = [
    "Sua call começa em 30 minutos",
    "",
    linha,
    l.leadTelefone ? `Telefone: ${l.leadTelefone}${zap ? ` (https://wa.me/${zap})` : ""}` : "",
    insta ? `Instagram: @${insta}` : "",
    l.link ? `Link da call: ${l.link}` : "",
    "",
    card ? `Card do lead: ${card}` : "",
    agenda,
  ].join("\n");

  return { assunto, html, texto };
}

