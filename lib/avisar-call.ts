// Entrega do aviso de call ao closer: e-mail com convite de calendário, e
// aviso no aparelho.
//
// Mora fora do comando porque `mutateState` é síncrono e puro — ele decide o
// que muda no documento, não fala com a rede. Quem chama isto é a rota, depois
// de o documento estar salvo: aviso de call que não aconteceu é pior do que
// call sem aviso.
//
// **Nada aqui pode derrubar o agendamento.** Sem chave do Resend, sem e-mail
// do closer, com a rede fora: a call continua marcada e o que fica é um
// registro de "e-mail pendente".
import { env } from "cloudflare:workers";
import { db } from "./d1";
import { audit } from "./auth";
import { montarEmailDaCall, type TipoDeAviso } from "./email-call";
import { base64, enviar } from "./email";
import { esquecerLembrete, guardarLembrete } from "./lembretes";
import { avisarPessoa } from "./push";
import type { Contact, Deal, Meeting, Member, State } from "./crm";

const vars = () => env as unknown as Record<string, string | undefined>;

export type ResultadoDoAviso = {
  email: "enviado" | "pendente" | "sem-destinatario" | "erro";
  motivo?: string;
  push?: { enviados: number; removidos: number; falhas: number };
};

export async function avisarCallDoCloser(opcoes: {
  state: State; meeting: Meeting; deal: Deal; contato: Contact;
  closer: Member; sdr?: Member; tipo: TipoDeAviso; sequencia?: number;
  auth?: Parameters<typeof audit>[0];
}): Promise<ResultadoDoAviso> {
  const { state, meeting, deal, contato, closer, sdr, tipo } = opcoes;
  const host = vars().APP_PUBLIC_HOST || "nexo-crm.nexoborba.workers.dev";

  // O aviso no aparelho sai primeiro: não depende de chave nenhuma e é o que
  // chega em segundos.
  let push: ResultadoDoAviso["push"];
  try {
    const quandoTexto = new Date(meeting.start).toLocaleString("pt-BR", {
      timeZone: state.settings?.timezone || "America/Sao_Paulo",
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    push = await avisarPessoa(closer.email, {
      titulo: tipo === "cancelada" ? "Call cancelada" : tipo === "remarcada" ? "Call remarcada" : "Call marcada para você",
      texto: `${contato.name || "Lead"} · ${quandoTexto}${sdr ? ` · por ${sdr.name}` : ""}`,
      url: "/#agenda", tag: `call-${meeting.id}`,
    });
  } catch { /* push é o reforço, não o canal */ }

  /* O lembrete de 30 minutos nasce aqui, numa tabela pequena e indexada pela
     hora de começo. O cron de um minuto lê DELA, e não do documento do CRM:
     meio megabyte por minuto para descobrir que não há call nenhuma é a
     leitura que derrubou o banco em 20/11. */
  try {
    if (tipo === "cancelada") await esquecerLembrete(meeting.id);
    else await guardarLembrete({
      meetingId: meeting.id, start: meeting.start, duracao: meeting.duration,
      closerEmail: closer.email, closerNome: closer.name,
      leadNome: contato.name || "Lead", sdrNome: sdr?.name ?? null,
      leadTelefone: contato.phone || null, leadInstagram: contato.instagram || null,
      dealId: deal.id, link: meeting.link || null, sdrEmail: sdr?.email || null,
    });
  } catch { /* o lembrete é reforco; a call já está marcada */ }

  const email = montarEmailDaCall({ ...opcoes, host });
  if (!email) return { email: "sem-destinatario", motivo: "o closer não tem e-mail no cadastro", push };

  /* A fila cuida do resto: tenta agora e, se não sair, tenta de novo no cron.
     A chave junta o tipo, a call e o horário — remarcar duas vezes para o
     mesmo horário não manda dois e-mails, remarcar para outro manda. */
  const r = await enviar({
    chave: `call.${tipo}:${meeting.id}:${meeting.start}`,
    tipo: `call ${tipo}`,
    para: email.paraEmail,
    assunto: email.assunto,
    html: email.html,
    texto: email.texto,
    anexo: {
      nome: "call.ics",
      conteudoBase64: base64(email.ics),
      // O tipo é o que faz o cliente de e-mail oferecer "adicionar ao
      // calendário" em vez de baixar um arquivo solto.
      tipo: `text/calendar; method=${tipo === "cancelada" ? "CANCEL" : "REQUEST"}; charset=UTF-8`,
    },
  });
  if (r.estado === "enviado" || r.estado === "repetido") return { email: "enviado", push };
  /* Endereço de teste: o caminho funcionou, só não havia para quem entregar. */
  if (r.estado === "endereco-de-teste") return { email: "enviado", motivo: "endereço de teste", push };
  if (r.estado === "sem-destinatario") return { email: "sem-destinatario", motivo: "o closer não tem e-mail no cadastro", push };
  /* Pendente não é erro: é o estado em que o CRM fica até a chave entrar, e a
     fila reenvia sozinha. Fica no log para quem for conferir depois. */
  try {
    await audit(opcoes.auth ?? null, "call.email_pendente", "meetings", meeting.id, {
      para: email.paraEmail, assunto: email.assunto, tipo, motivo: r.motivo,
    });
  } catch { /* log não pode derrubar o agendamento */ }
  return { email: "pendente", motivo: r.motivo, push };
}

/** Reúne as peças do documento que o aviso precisa. `null` quando falta alguma. */
export function pecasDaCall(state: State, meetingId: string) {
  const meeting = state.meetings.find((m) => m.id === meetingId);
  if (!meeting) return null;
  const deal = state.deals.find((d) => d.id === meeting.dealId);
  if (!deal) return null;
  const contato = state.contacts.find((c) => c.id === deal.contactId);
  if (!contato) return null;
  const closer = state.members.find((m) => m.id === meeting.ownerId);
  if (!closer) return null;
  const sdr = state.members.find((m) => m.id === deal.sdrId);
  return { meeting, deal, contato, closer, sdr };
}

/**
 * O que mudou entre o documento de antes e o de depois, do ponto de vista das
 * calls. É daqui que sai o tipo do aviso.
 */
export function callQueMudou(antes: State, depois: State): { meetingId: string; tipo: TipoDeAviso } | null {
  for (const m of depois.meetings) {
    const velha = antes.meetings.find((x) => x.id === m.id);
    if (!velha) return m.status === "Agendada" ? { meetingId: m.id, tipo: "marcada" } : null;
    if (velha.status === "Agendada" && m.status === "Cancelada") return { meetingId: m.id, tipo: "cancelada" };
    // Trocar o horário ou o closer é remarcar: o convite anterior precisa ser
    // substituído no calendário de quem recebeu.
    if (m.status === "Agendada" && (velha.start !== m.start || velha.ownerId !== m.ownerId || velha.duration !== m.duration)) {
      return { meetingId: m.id, tipo: "remarcada" };
    }
  }
  return null;
}
