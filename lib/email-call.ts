// O aviso que o closer recebe quando uma call é marcada, remarcada ou
// cancelada.
//
// Vai por e-mail com anexo `.ics` — o closer abre e a call entra no calendário
// dele, com lembrete. Sem isso, "marquei pra você às 15h" vive no CRM e some
// da cabeça de quem tem cinco calls no dia.
//
// E vai também como aviso no aparelho, para quem tiver ligado: e-mail chega
// quando chega, e call marcada para daqui a uma hora não pode depender disso.
//
// O e-mail é o que o closer lê antes de entrar na call, muitas vezes no
// celular, a caminho. Por isso ele carrega o que decide a conversa — telefone
// com atalho de WhatsApp, Instagram, score com a cor da faixa, origem e a
// pauta que o SDR escreveu — e não só "fulano, 15h". A primeira versão tinha
// só nome e horário, e o closer abria o CRM no meio da call para descobrir
// com quem estava falando.
import type { Contact, Deal, Meeting, Member, State } from "./crm";
import { calcularScore, faixaDoScore } from "./score";
import { DURACAO_CALL } from "./agenda";

export type TipoDeAviso = "marcada" | "remarcada" | "cancelada";

const escapar = (s: string) =>
  String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));

/** Texto do iCalendar: quebra de linha, vírgula e ponto e vírgula são escapados. */
const ics = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => `\\${c}`);

const carimbo = (iso: string) => `${new Date(iso).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;

/**
 * O convite de calendário.
 *
 * `METHOD:REQUEST` com `SEQUENCE` crescente é o que faz o remarcado SUBSTITUIR
 * o evento anterior em vez de criar um segundo: o `UID` é o mesmo da reunião,
 * e o calendário casa os dois. `CANCEL` apaga.
 */
export function montarIcs(opcoes: {
  meeting: Meeting; contato: Contact; deal: Deal; closer: Member; sdr?: Member;
  tipo: TipoDeAviso; host: string; timezone: string; sequencia: number;
}): string {
  const { meeting, contato, deal, closer, sdr, tipo, host, sequencia } = opcoes;
  const inicio = new Date(meeting.start);
  const fim = new Date(inicio.getTime() + (meeting.duration || DURACAO_CALL) * 60_000);
  const titulo = `Call AdsBorba: ${contato.name}`;
  const descricao = [
    `Lead: ${contato.name}`,
    contato.phone ? `Telefone: ${contato.phone}` : "",
    contato.instagram ? `Instagram: @${String(contato.instagram).replace(/^@/, "")}` : "",
    deal.product ? `Produto: ${deal.product}` : "",
    meeting.link ? `Link da call: ${meeting.link}` : "",
    meeting.notes ? `Pauta: ${meeting.notes}` : "",
    deal.notes ? `Observações: ${deal.notes}` : "",
    sdr ? `Marcada por: ${sdr.name}` : "",
    `Card: https://${host}/?lead=${deal.id}`,
  ].filter(Boolean).join("\n");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AXO CRM//Call//PT-BR",
    `METHOD:${tipo === "cancelada" ? "CANCEL" : "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:call-${meeting.id}@nexo-crm`,
    `SEQUENCE:${sequencia}`,
    `DTSTAMP:${carimbo(new Date().toISOString())}`,
    `DTSTART:${carimbo(inicio.toISOString())}`,
    `DTEND:${carimbo(fim.toISOString())}`,
    `SUMMARY:${ics(titulo)}`,
    `DESCRIPTION:${ics(descricao)}`,
    meeting.link ? `LOCATION:${ics(meeting.link)}` : "LOCATION:A combinar",
    `ORGANIZER;CN=${ics(sdr?.name ?? "AXO CRM")}:mailto:${sdr?.email || "nexo@nexo.local"}`,
    `ATTENDEE;CN=${ics(closer.name)};RSVP=TRUE:mailto:${closer.email}`,
    `STATUS:${tipo === "cancelada" ? "CANCELLED" : "CONFIRMED"}`,
    /* Lembrete 30 minutos antes, o mesmo prazo do aviso que o CRM manda por
       e-mail. Eram 15, e dois lembretes em horários diferentes para a mesma
       call fazem a pessoa desconfiar dos dois. */
    ...(tipo === "cancelada" ? [] : [
      "BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY",
      `DESCRIPTION:${ics(titulo)}`, "END:VALARM",
    ]),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export type EmailDaCall = { assunto: string; html: string; texto: string; ics: string; paraEmail: string };

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** As partes da data, já no fuso do workspace. */
function partes(iso: string, tz: string) {
  const f = new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz, day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const p = (t: string) => f.find((x) => x.type === t)?.value ?? "";
  /* O dia da semana sai de uma data reconstruída no fuso certo: pegar
     `weekday` do formatador devolve "qua." com ponto e abreviado conforme o
     ambiente, e aqui o texto precisa ser previsível. */
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: tz }));
  return {
    diaSemana: DIAS[d.getDay()], diaCurto: DIAS_CURTOS[d.getDay()],
    dia: d.getDate(), mes: MESES[d.getMonth()],
    curta: `${p("day")}/${p("month")}`, hora: `${p("hour")}:${p("minute")}`,
  };
}

/** Só dígitos, com o 55 na frente: é o que o `wa.me` aceita. */
function paraWhatsapp(telefone: string) {
  const d = String(telefone ?? "").replace(/\D/g, "");
  if (d.length < 10) return "";
  return d.startsWith("55") ? d : `55${d}`;
}

/** Um botão que funciona no Gmail, no Outlook e no Apple Mail: `<a>` com padding. */
const botao = (href: string, texto: string, fundo: string, cor = "#ffffff") =>
  `<a href="${escapar(href)}" style="display:inline-block;background:${fundo};color:${cor};text-decoration:none;`
  + `padding:13px 20px;border-radius:9px;font-weight:600;font-size:14px;line-height:1;margin:0 8px 8px 0">${escapar(texto)}</a>`;

const linha = (rotulo: string, valor: string) =>
  `<tr><td style="padding:9px 0;color:#7c8698;font-size:12px;width:132px;vertical-align:top">${escapar(rotulo)}</td>`
  + `<td style="padding:9px 0;font-size:14px;color:#1e2430">${valor}</td></tr>`;

const vazio = (texto: string) => `<span style="color:#9aa3b2">${texto}</span>`;

export function montarEmailDaCall(opcoes: {
  state: State; meeting: Meeting; deal: Deal; contato: Contact;
  closer: Member; sdr?: Member; tipo: TipoDeAviso; host: string; sequencia?: number;
  /** Por que foi remarcada ou cancelada, quando houver. */
  motivo?: string;
}): EmailDaCall | null {
  const { state, meeting, deal, contato, closer, sdr, tipo, host, motivo } = opcoes;
  if (!closer.email) return null;

  const tz = state.settings?.timezone || "America/Sao_Paulo";
  const p = partes(meeting.start, tz);
  const duracao = meeting.duration || DURACAO_CALL;
  const fim = partes(new Date(Date.parse(meeting.start) + duracao * 60_000).toISOString(), tz);
  const verbo = tipo === "marcada" ? "marcada" : tipo === "remarcada" ? "remarcada" : "cancelada";

  /* O assunto é lido numa lista com dezenas de mensagens: quem, que dia, que
     hora — nessa ordem, e nada mais. */
  const assunto = `Call ${verbo}: ${contato.name || "Lead"} · ${p.diaCurto} ${p.curta} às ${p.hora}`;

  const score = calcularScore(deal.prequal, state.scorePesos);
  const faixa = score ? faixaDoScore(score.valor) : null;
  const zap = paraWhatsapp(contato.phone || "");
  const insta = String(contato.instagram ?? "").replace(/^@/, "");
  const funil = state.funnels?.find((f) => f.id === deal.funnelId)?.name || "";

  const cancelada = tipo === "cancelada";
  const cor = cancelada ? "#8a4450" : "#2f6bff";
  const fundoFaixa = cancelada ? "#fdf2f4" : "#eef3ff";

  const corpo = [
    linha("Telefone", contato.phone
      ? `${escapar(contato.phone)}${zap ? ` &nbsp;<a href="https://wa.me/${zap}" style="color:#1f9d55;text-decoration:none;font-weight:600">Chamar no WhatsApp</a>` : ""}`
      : vazio("não informado")),
    linha("Instagram", insta
      ? `<a href="https://instagram.com/${escapar(insta)}" style="color:#2f6bff;text-decoration:none">@${escapar(insta)}</a>`
      : vazio("não informado")),
    linha("E-mail", contato.email
      ? `<a href="mailto:${escapar(contato.email)}" style="color:#2f6bff;text-decoration:none">${escapar(contato.email)}</a>`
      : vazio("não informado")),
    linha("Score", faixa && score
      ? `<span style="display:inline-block;background:${faixa.cor};color:${faixa.texto};border-radius:20px;padding:4px 11px;font-weight:700;font-size:13px">${score.valor} · ${escapar(faixa.nome)}</span>`
        + (score.completo ? "" : ` ${vazio("pré-qualificação incompleta")}`)
      : vazio("sem pré-qualificação")),
    funil ? linha("Origem", escapar(funil)) : "",
    deal.source ? linha("Canal", escapar(deal.source)) : "",
    deal.product ? linha("Produto", escapar(deal.product)) : "",
    meeting.link ? linha("Link da call",
      `<a href="${escapar(meeting.link)}" style="color:#2f6bff;text-decoration:none;word-break:break-all">${escapar(meeting.link)}</a>`) : "",
    linha("Pauta", meeting.notes ? escapar(meeting.notes) : vazio("sem pauta registrada")),
    deal.notes ? linha("Observações do SDR", escapar(deal.notes)) : "",
    motivo ? linha(cancelada ? "Motivo do cancelamento" : "Motivo da mudança", escapar(motivo)) : "",
  ].filter(Boolean).join("");

  const abertura = cancelada
    ? "Esta call foi cancelada. O horário voltou a ficar livre na sua agenda."
    : tipo === "remarcada"
      ? "Esta call mudou de horário. O convite em anexo substitui o anterior no seu calendário."
      : "Uma call foi marcada para você. O convite em anexo entra no seu calendário, com lembrete 30 minutos antes.";

  /* `color-scheme: light only` pede ao cliente de e-mail que não inverta as
     cores no modo escuro. O Gmail do Android inverte mesmo assim em alguns
     casos, e é por isso que todo fundo aqui é declarado explicitamente: texto
     escuro sobre fundo branco declarado sobrevive à inversão; texto escuro
     sobre fundo herdado some. */
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${escapar(assunto)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f7;color-scheme:light only">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapar(contato.name || "Lead")} · ${p.diaCurto} ${p.curta} às ${p.hora} · ${duracao} min</div>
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
  <p style="margin:0 0 4px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:${cor}">Call ${escapar(verbo)}</p>
  <h1 style="margin:0;font-size:23px;font-weight:700;letter-spacing:-.5px;color:#1e2430">${escapar(contato.name || "Lead")}</h1>
</td></tr>

<tr><td style="padding:16px 26px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fundoFaixa};border-radius:12px">
    <tr><td style="padding:16px 18px">
      <p style="margin:0;font-size:13px;color:#4a5365">${escapar(p.diaSemana.charAt(0).toUpperCase() + p.diaSemana.slice(1))}, ${p.dia} de ${escapar(p.mes)}</p>
      <p style="margin:4px 0 0;font-size:27px;font-weight:700;letter-spacing:-.8px;color:${cor}${cancelada ? ";text-decoration:line-through" : ""}">${p.hora} às ${fim.hora}</p>
      <p style="margin:4px 0 0;font-size:12px;color:#7c8698">${duracao} minutos · horário de Brasília</p>
    </td></tr>
  </table>
</td></tr>

<tr><td style="padding:16px 26px 0">
  <p style="margin:0;font-size:14px;line-height:1.65;color:#4a5365">${escapar(abertura)}</p>
</td></tr>

<tr><td style="padding:6px 26px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${corpo}</table>
</td></tr>

<tr><td style="padding:20px 26px 0">
  ${cancelada ? "" : botao(`https://${host}/?lead=${encodeURIComponent(deal.id)}`, "Abrir o card do lead", "#2f6bff")}
  ${botao(`https://${host}/#agenda`, "Ver na agenda", "#eef0f4", "#1e2430")}
</td></tr>

<tr><td style="padding:10px 26px 24px">
  <p style="margin:12px 0 0;padding-top:15px;border-top:1px solid #eef0f3;font-size:12px;line-height:1.7;color:#8a93a3">
    Marcada por ${escapar(sdr?.name || "AXO CRM")}${sdr ? " (SDR)" : ""}.
    ${cancelada ? "O convite em anexo tira a call do seu calendário." : "O arquivo em anexo põe a call no seu calendário."}
  </p>
</td></tr>

</table></td></tr></table></body></html>`;

  const texto = [
    `Call ${verbo}: ${contato.name || "Lead"}`,
    `${p.diaSemana}, ${p.dia} de ${p.mes} · ${p.hora} às ${fim.hora} (Brasília) · ${duracao} minutos`,
    "",
    abertura,
    "",
    contato.phone ? `Telefone: ${contato.phone}${zap ? ` (https://wa.me/${zap})` : ""}` : "",
    insta ? `Instagram: @${insta}` : "",
    contato.email ? `E-mail: ${contato.email}` : "",
    score && faixa ? `Score: ${score.valor} (${faixa.nome})` : "",
    funil ? `Origem: ${funil}` : "",
    deal.source ? `Canal: ${deal.source}` : "",
    deal.product ? `Produto: ${deal.product}` : "",
    meeting.link ? `Link da call: ${meeting.link}` : "",
    meeting.notes ? `Pauta: ${meeting.notes}` : "",
    deal.notes ? `Observações do SDR: ${deal.notes}` : "",
    motivo ? `Motivo: ${motivo}` : "",
    `Marcada por: ${sdr?.name || "AXO CRM"}`,
    "",
    `Card do lead: https://${host}/?lead=${deal.id}`,
    `Agenda: https://${host}/#agenda`,
  ].filter(Boolean).join("\n");

  return {
    assunto, html, texto, paraEmail: closer.email,
    ics: montarIcs({ meeting, contato, deal, closer, sdr, tipo, host, timezone: tz, sequencia: opcoes.sequencia ?? 0 }),
  };
}
