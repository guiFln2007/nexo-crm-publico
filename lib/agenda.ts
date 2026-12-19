// Horários livres do closer.
//
// O closer cadastra janelas que se repetem toda semana ("terça, 09:00 às
// 12:00"). O SDR, na hora de marcar, não digita data: escolhe um horário que
// está livre de verdade. Isso tira do caminho o vai e volta de "esse horário
// não dá" e impede a marcação em cima de outra call.
//
// Tudo em Brasília. Marcar call pelo relógio do servidor já derrubou gente:
// o Worker roda em UTC e um "14:00" sem fuso vira 11:00 aqui.
import type { State } from "./crm";

export type Janela = { id: string; memberId: string; project: string; dia: number; inicio: string; fim: string };
export type Horario = { inicio: string; fim: string; dia: string };

const FUSO = "America/Sao_Paulo";

/**
 * Toda call do comercial dura uma hora.
 *
 * O número não aparece em lugar nenhum da interface: ele existe para cortar a
 * janela do closer em horários e para a conferência de conflito saber quanto
 * tempo cada call ocupa. Deixar o SDR escolher duração só criava grade
 * desencontrada — 45 na tela da Agenda e 30 no modal marcavam horários que não
 * batiam entre si.
 */
export const DURACAO_CALL = 60;
export const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;

const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** O dia comercial (YYYY-MM-DD) e o dia da semana, no fuso de Brasília. */
export function diaEmBrasilia(at: Date) {
  const data = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: FUSO, weekday: "short" }).format(at);
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
  return { data, dia };
}

/**
 * O instante exato de `YYYY-MM-DD HH:MM` em Brasília.
 *
 * O deslocamento é lido do próprio fuso em vez de fixar -03:00: o Brasil já
 * teve horário de verão e pode voltar a ter, e um número cravado no código
 * erra por uma hora no dia em que isso acontecer.
 */
export function instante(data: string, hora: string): number {
  const aproximado = Date.parse(`${data}T${hora}:00Z`);
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(aproximado));
  const p = (t: string) => Number(local.find((x) => x.type === t)?.value ?? 0);
  const comoFicou = Date.UTC(p("year"), p("month") - 1, p("day"), p("hour"), p("minute"));
  return aproximado + (aproximado - comoFicou);
}

type Bloco = { start: string; duration: number };

const ocupado = (inicio: number, fim: number, agenda: Bloco[]) =>
  agenda.some((m) => {
    const i = Date.parse(m.start), f = i + m.duration * 60_000;
    return inicio < f && fim > i;
  });

/**
 * Os horários livres do closer nos próximos `dias`.
 *
 * Livre é o que cabe numa janela cadastrada, não colide com call já agendada
 * dele e não está no passado. Nada de "quase livre": o SDR só vê o que pode
 * marcar.
 */
export function horariosLivres(
  state: State, memberId: string, duracao = DURACAO_CALL,
  { agora = new Date(), dias = 14, limite = 60 } = {},
): Horario[] {
  const janelas = (state.disponibilidade || []).filter((j) => j.memberId === memberId);
  if (!janelas.length) return [];
  // `ocupacao` é a projeção que o servidor manda para todo mundo; `meetings` só
  // traz as calls dos leads que a pessoa enxerga. Sem o primeiro, o SDR ofereceria
  // horário já tomado por um lead do colega.
  const agenda: Bloco[] = state.ocupacao
    ? state.ocupacao.filter((o) => o.ownerId === memberId)
    : state.meetings.filter((m) => m.ownerId === memberId && m.status === "Agendada");
  const livres: Horario[] = [];

  for (let d = 0; d < dias && livres.length < limite; d++) {
    const quando = new Date(agora.getTime() + d * 86_400_000);
    const { data, dia } = diaEmBrasilia(quando);
    for (const j of janelas.filter((x) => x.dia === dia)) {
      for (let m = minutos(j.inicio); m + duracao <= minutos(j.fim); m += duracao) {
        const inicio = instante(data, hhmm(m)), fim = inicio + duracao * 60_000;
        if (inicio <= agora.getTime() || ocupado(inicio, fim, agenda)) continue;
        livres.push({ inicio: new Date(inicio).toISOString(), fim: new Date(fim).toISOString(), dia: data });
        if (livres.length >= limite) break;
      }
    }
  }
  return livres.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** Como o horário aparece para quem escolhe. */
export function rotuloDoHorario(iso: string) {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, weekday: "short", day: "2-digit", month: "2-digit" }).format(d);
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${dia.replace(".", "")} · ${hora}`;
}
