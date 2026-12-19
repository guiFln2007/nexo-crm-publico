// O lead não apareceu na call.
//
// Até aqui o CRM não tinha como registrar isso. O que existia era INFERÊNCIA:
// `lib/metricas.ts` chamava de no-show a reunião cancelada depois da hora
// marcada, e `lib/desempenho.ts` fazia `callsRecebidas - callsFeitas`. A
// segunda conta é pior do que parece — call marcada para a semana que vem
// ainda não aconteceu, e entrava no número como se o lead tivesse faltado.
//
// Agora é um FATO, com quem marcou e quando. Três coisas andam juntas:
//
//   1. a call fica `No-show`. Ela NÃO é apagada: continua no histórico do lead
//      e na agenda, com o horário em que era para acontecer. Como a ocupação
//      do closer só olha `status === 'Agendada'` (ver `visibleState`), o
//      horário volta a ficar livre sozinho se a call ainda era futura — e se
//      já passou, não havia o que liberar;
//   2. o lead vai para a COLUNA No-show (09/12). Antes ele voltava para
//      `booking`, que cai em "Em conversa" no quadro: ficava enterrado no meio
//      da primeira coluna, com o horário queimado e sem ninguém ver que havia
//      remarcação esperando;
//   3. nada de feedback nem de etapa final. No-show não é call feita (o lead
//      não foi atendido) nem perda (ninguém disse não) — ver o requisito nas
//      métricas: ele tem a coluna dele.
//
// O DESFAZER existe porque este botão fica ao lado de "Registrar resultado" no
// card, e o dedo erra. Ele repõe o estado anterior guardado em `deal.noShow`,
// e não inverte a operação: inverter erraria no caso em que outra pessoa mexeu
// no lead no meio do caminho. É o mesmo princípio do histórico da Agenda.
import type { Actor, Deal, Meeting, Stage } from "./crm";

/** Por quanto tempo o no-show pode ser desfeito. */
export const JANELA_DESFAZER_MS = 10 * 60 * 1000;

/** O que o lead guarda quando alguém marca o no-show. */
export type NoShow = {
  /** Quando foi marcado. */
  em: string;
  porId: string;
  porNome: string;
  /** A call que não aconteceu. */
  meetingId: string;
  /** O horário em que ela era para acontecer, para o aviso e para a tela. */
  inicioDaCall: string;
  /** A etapa de onde o lead saiu, para o desfazer repor. */
  stageAntes: Stage;
};

/**
 * A call que um no-show pode marcar: a reunião AGENDADA deste lead.
 *
 * Cancelada não entra (já não vale), e `Realizada` muito menos — se o closer
 * registrou o resultado, o lead apareceu.
 */
export const callDoNoShow = (deal: Deal, meetings: Meeting[], meetingId?: string): Meeting | undefined =>
  meetings.find((m) => m.dealId === deal.id && m.status === "Agendada" && (!meetingId || m.id === meetingId));

/**
 * Quem pode marcar: o closer da call, o SDR do lead e quem administra.
 *
 * O dono do lead entra pelo `podeMoverLead` que o comando já aplica; esta
 * função é o recorte de quem RESPONDE pela call, que é mais estreito.
 */
export function podeMarcarNoShow(deal: Deal, call: Meeting, actor: Actor): boolean {
  if (actor.isOwner || actor.role === "Administrador" || actor.role === "Gestor") return true;
  return call.ownerId === actor.id || deal.sdrId === actor.id || deal.closerId === actor.id;
}

/** O no-show ainda está dentro da janela de desfazer? */
export const podeDesfazer = (noShow: NoShow | undefined, agora: number): boolean =>
  !!noShow && agora - Date.parse(noShow.em) < JANELA_DESFAZER_MS;

/** Quanto resta da janela, em segundos — é o que a tela mostra no aviso. */
export const segundosParaDesfazer = (noShow: NoShow | undefined, agora: number): number =>
  !noShow ? 0 : Math.max(0, Math.round((JANELA_DESFAZER_MS - (agora - Date.parse(noShow.em))) / 1000));

/**
 * A hora da call no fuso da operação, como ela aparece no aviso e no card.
 *
 * O Worker roda em UTC, e "a call das 14:00" é 14:00 para quem trabalha, não
 * 17:00. Sem o fuso explícito o SDR recebe um push com a hora errada, que é a
 * pior forma de errar num aviso que pede ação.
 */
export const horaDaCall = (inicio: string, timeZone = "America/Sao_Paulo"): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(inicio));

/** O aviso que vai para o aparelho do SDR. Sem emoji, como todo texto do CRM. */
export function avisoDoNoShow(nomeDoLead: string, inicioDaCall: string, timeZone?: string) {
  return {
    titulo: "No-show",
    texto: `No-show: ${nomeDoLead} não apareceu na call das ${horaDaCall(inicioDaCall, timeZone)}. Remarque.`,
  };
}

/**
 * O no-show desta call, se houver — registrado OU inferido.
 *
 * O registro é a fonte boa. A inferência continua porque o histórico de antes
 * de 08/12 não tem registro nenhum, e apagar o número de novembro para
 * estrear a coluna seria trocar um dado ruim por nenhum dado.
 */
export function noShowDaCall(call: Meeting, deal: Deal | undefined, agora: number): boolean {
  if (call.status === "No-show") return true;
  if (deal?.noShow?.meetingId === call.id) return true;
  // O que valia antes: cancelada depois da hora, ou perdida por não comparecer.
  if (call.status === "Cancelada" && Date.parse(call.start) < agora) return true;
  return !!deal && deal.stage === "lost" && /comparec|no.?show|sumiu|não apareceu/i.test(deal.lossReason || "");
}

// ---------------------------------------------------------------------------
// Há quanto tempo ninguém fala com este lead
// ---------------------------------------------------------------------------
//
// O card na coluna No-show mostra isso ao vivo, porque o custo do no-show não
// é a call perdida: é o lead esfriando enquanto ninguém remarca. Um número que
// anda sozinho faz a pergunta que a coluna existe para fazer.

export type Contato = {
  /** Quando foi. */
  em: string;
  /** De onde saiu, para o tooltip dizer — número sem procedência não se audita. */
  fonte: "mensagem" | "call";
};

/**
 * O último contato REAL com o lead.
 *
 * Conta mensagem trocada com ele, nos dois sentidos: a que ele mandou e a que
 * a equipe respondeu. NÃO conta nota interna nem rascunho — escrever um
 * bilhete para si mesmo não é falar com o lead, e seria a forma mais fácil de
 * zerar o contador sem ter feito nada.
 *
 * Sem mensagem nenhuma, a referência é a CALL QUE ELE FALTOU: é o último
 * momento em que a equipe esperava por ele, e é dali que o silêncio começa a
 * contar.
 */
export function ultimoContato(
  deal: { id: string; noShow?: NoShow },
  mensagens: { dealId: string; at: string; direction: "in" | "out" | "note"; status: string }[],
): Contato | null {
  const doLead = mensagens
    .filter((m) => m.dealId === deal.id && m.direction !== "note" && m.status !== "draft" && m.status !== "note")
    .sort((a, b) => b.at.localeCompare(a.at));
  if (doLead[0]) return { em: doLead[0].at, fonte: "mensagem" };
  if (deal.noShow?.inicioDaCall) return { em: deal.noShow.inicioDaCall, fonte: "call" };
  return null;
}

/**
 * "há 2h 15min", "há 3d 4h", "há 12min".
 *
 * Duas casas no máximo: "há 3d 4h 12min" é preciso e ninguém lê. A unidade
 * menor some quando a maior já passa de um dia, que é quando ela deixa de
 * mudar a decisão de quem olha.
 */
export function desde(em: string, agora: number): string {
  const ms = Math.max(0, agora - Date.parse(em));
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60), restoMin = min % 60;
  if (h < 24) return restoMin ? `há ${h}h ${restoMin}min` : `há ${h}h`;
  const d = Math.floor(h / 24), restoH = h % 24;
  return restoH ? `há ${d}d ${restoH}h` : `há ${d}d`;
}

/** Verde até 2h, amarelo até 24h, vermelho depois. */
export function urgencia(em: string, agora: number): "ok" | "atencao" | "tarde" {
  const horas = Math.max(0, agora - Date.parse(em)) / 3_600_000;
  if (horas < 2) return "ok";
  if (horas < 24) return "atencao";
  return "tarde";
}

/** O que o tooltip diz: de onde veio o horário, e qual é ele. */
export function origemDoContato(c: Contato, timeZone?: string): string {
  const quando = new Intl.DateTimeFormat("pt-BR", {
    timeZone: timeZone || "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(c.em));
  return c.fonte === "mensagem"
    ? `Última mensagem trocada com o lead, em ${quando}.`
    : `Não há mensagem registrada. Contando desde a call que ele faltou, em ${quando}.`;
}
