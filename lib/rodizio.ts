// Rodízio de leads: lead parado na mão de alguém volta para a fila.
//
// A regra combinada: passou o tempo sem ninguém tocar no lead, ele sai de quem
// está com ele e vai para o próximo da roda. Nasce DESLIGADO — rodízio é
// decisão de operação, não de software, e ligar sozinho tiraria lead das mãos
// de alguém sem aviso.
//
// O QUE CONTA COMO TOQUE
// Mensagem enviada para o lead, ou qualquer registro feito por uma pessoa no
// histórico dele (nota, mudança de etapa, tarefa). O que a automação escreve
// não conta: senão o próprio cron "tocaria" o lead e o relógio nunca viraria.
//
// QUANDO NÃO RODA
// Fora do horário comercial configurado em Administração → Divisão e comissões.
// Lead que chega 19h não pode ser rodado a noite inteira entre gente dormindo.
import { funcaoDe, naLixeira } from "./crm";
import type { Deal, Member, State } from "./crm";

export type ConfigRodizio = { ativo: boolean; minutos: number };

export const RODIZIO_PADRAO: ConfigRodizio = { ativo: false, minutos: 15 };

export type Passagem = { dealId: string; de: string; para: string; minutosParado: number };

/** Etapa em que o lead ainda está sendo trabalhado. Ganho e perdido não giram. */
const ABERTO = new Set(["conversation", "booking", "scheduled", "callDone", "followup"]);

/** Nome de quem a automação assina no histórico. Toque de robô não conta. */
const ROBOS = new Set(["cron", "Automação", "automacao", "sistema", "Nexo", "AXO"]);

const ms = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);

/**
 * Último momento em que uma PESSOA mexeu neste lead. Se nunca mexeu, vale o
 * momento em que ele caiu na mão de alguém.
 */
export function ultimoToque(d: Deal, state: State): number {
  let t = ms(d.atribuidoEm || d.createdAt);
  for (const h of d.history || []) {
    if (ROBOS.has(h.actor)) continue;
    const q = ms(h.at);
    if (Number.isFinite(q) && q > t) t = q;
  }
  for (const m of state.messages) {
    if (m.dealId !== d.id || m.direction !== "out") continue;
    const q = ms(m.at);
    if (Number.isFinite(q) && q > t) t = q;
  }
  return t;
}

/** Está dentro do horário em que a operação atende? Sem horário configurado, sempre. */
export function dentroDoExpediente(state: State, agora: number): boolean {
  const r = state.divisao?.rodizio;
  if (!r || !r.inicio || !r.fim) return true;
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: state.settings?.timezone || "America/Sao_Paulo",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const partes = Object.fromEntries(fmt.formatToParts(new Date(agora)).map((p) => [p.type, p.value]));
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(partes.weekday);
  if (r.dias?.length && !r.dias.includes(dia)) return false;
  const hora = `${partes.hour}:${partes.minute}`;
  return hora >= r.inicio && hora <= r.fim;
}

/** Quem pode receber lead desta operação, na ordem fixa da equipe. */
export function fila(state: State, operacao: string): Member[] {
  return state.members.filter((m) =>
    m.active && funcaoDe(m) !== "" && (m.projects || []).includes(operacao));
}

/**
 * Decide as passagens de bastão. Não altera nada: devolve o que deveria mudar,
 * para quem chama gravar (e para o teste conferir).
 */
export function calcularRodizio(state: State, config: ConfigRodizio, agora = Date.now()): Passagem[] {
  if (!config.ativo || config.minutos < 1) return [];
  if (!dentroDoExpediente(state, agora)) return [];

  const limite = config.minutos * 60_000;
  const passagens: Passagem[] = [];

  for (const operacao of state.projects) {
    const pessoas = fila(state, operacao);
    if (pessoas.length < 2) continue; // com uma pessoa só não há para quem passar

    for (const d of state.deals) {
      if (naLixeira(d)) continue;
      if (d.project !== operacao || !ABERTO.has(d.stage) || !d.ownerId) continue;
      const parado = agora - ultimoToque(d, state);
      if (!Number.isFinite(parado) || parado < limite) continue;

      const atual = pessoas.findIndex((p) => p.id === d.ownerId);
      // Dono fora da fila (saiu da equipe, mudou de papel): entra o primeiro.
      const proximo = pessoas[(atual + 1) % pessoas.length];
      if (!proximo || proximo.id === d.ownerId) continue;

      passagens.push({
        dealId: d.id, de: d.ownerId, para: proximo.id,
        minutosParado: Math.floor(parado / 60_000),
      });
    }
  }
  return passagens;
}

/**
 * Aplica as passagens no documento. O relógio de cada lead reinicia na troca
 * (`atribuidoEm`), senão ele giraria de novo no minuto seguinte, rodando a
 * equipe inteira em meia hora.
 */
export function aplicarRodizio(state: State, passagens: Passagem[], agora = Date.now()): State {
  if (!passagens.length) return state;
  const quando = new Date(agora).toISOString();
  const nome = (id: string) => state.members.find((m) => m.id === id)?.name ?? "alguém";

  for (const p of passagens) {
    const d = state.deals.find((x) => x.id === p.dealId);
    if (!d) continue;
    d.ownerId = p.para;
    d.atribuidoEm = quando;
    d.updatedAt = quando;
    d.history.unshift({
      id: `rodizio:${p.dealId}:${quando}`,
      at: quando,
      actor: "cron",
      project: d.project,
      text: `Rodízio: ${p.minutosParado} min sem contato, passou de ${nome(p.de)} para ${nome(p.para)}.`,
    });
    d.history = d.history.slice(0, 200);
  }
  return state;
}
