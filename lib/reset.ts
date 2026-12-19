// O reset das métricas: a operação começa a contar de uma data.
//
// O CRM rodou três semanas sendo testado por mim e por duas pessoas. Quando a
// equipe entrou de verdade, o número de cada um já vinha com lead de mentira,
// call de teste e tarefa que ninguém fez — e closer que abre o painel e vê
// "3 calls" que não existiram para de acreditar no painel inteiro.
//
// O reset é feito de duas peças, e elas resolvem coisas diferentes:
//
//   1. a DATA de início. Desempenho, Métricas e o funil ignoram o que
//      aconteceu antes dela. A venda NÃO: dinheiro recebido continua no
//      Financeiro e na Visão geral, porque aquilo entrou na conta do mês.
//   2. a LISTA do que foi arquivado: os cards, calls, tarefas e follow-ups do
//      período de teste, que somem da tela mas continuam no documento.
//
// Nada é apagado. `state.reset` é um objeto só: tirar ele de lá devolve tudo
// exatamente como estava, e é isso que `scripts/reset-metricas.mjs --desfazer`
// faz.

import type { State } from "./crm";

export type Reset = {
  /** Quando a operação passou a contar. ISO, em UTC. */
  em: string;
  /** Quem pediu, para o histórico. */
  por?: string;
  cards: string[];
  calls: string[];
  tasks: string[];
  followups: string[];
};

export const resetDe = (s: State | null | undefined): Reset | null => {
  const r = (s as unknown as { reset?: Reset })?.reset;
  return r && typeof r.em === "string" ? r : null;
};

/**
 * O estado sem o que o reset arquivou.
 *
 * É o filtro da TELA: o card de teste sai do pipeline, a call de teste sai da
 * agenda, a tarefa sai da lista. O que aconteceu antes do reset e não está na
 * lista continua aparecendo — histórico de venda, por exemplo.
 */
export function semArquivados(s: State): State {
  const r = resetDe(s);
  if (!r) return s;
  const cards = new Set(r.cards), calls = new Set(r.calls), tasks = new Set(r.tasks), fups = new Set(r.followups);
  if (!cards.size && !calls.size && !tasks.size && !fups.size) return s;
  return {
    ...s,
    deals: s.deals.filter((d) => !cards.has(d.id)),
    meetings: s.meetings.filter((m) => !calls.has(m.id)),
    tasks: s.tasks.filter((t) => !tasks.has(t.id)),
    followups: (s.followups || []).filter((f) => !fups.has(f.id)),
    lixeira: (s.lixeira || []).filter((d) => !cards.has(d.id)),
  };
}

/**
 * O estado como as MÉTRICAS devem ver: sem o arquivado e sem o que nasceu
 * antes do início da operação.
 *
 * O corte é pela criação do card, e não pelo evento: um lead de outubro que
 * fechou hoje não é mérito de ninguém nesta contagem — ele foi trabalhado
 * antes de o cronômetro começar. Vale o mesmo para call e tarefa.
 */
/**
 * Quanto o fuso está deslocado do UTC NAQUELE instante, em milissegundos.
 *
 * Calculado pelo próprio `Intl` em vez de um `-3` escrito na mão: o Brasil já
 * teve horário de verão e pode voltar a ter, e nesse dia um offset fixo
 * passaria a cortar a métrica uma hora fora do lugar.
 */
function offsetDoFuso(ts: number, timeZone: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ts));
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value])) as Record<string, string>;
  const comoSeFosseUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return comoSeFosseUtc - ts;
}

/** `2026-12-14T00:00` lido no fuso da operação → ISO em UTC. */
export function localParaIso(local: string, timeZone = "America/Sao_Paulo"): string {
  const [dia, hora = "00:00"] = local.split("T");
  const [Y, M, D] = dia.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  const ingenuo = Date.UTC(Y, M - 1, D, hh || 0, mm || 0);
  /* Duas voltas: a primeira usa o offset do instante errado (o ingênuo), a
     segunda já pergunta o offset do instante certo. É o que acerta a hora na
     véspera de uma virada de fuso. */
  let ts = ingenuo - offsetDoFuso(ingenuo, timeZone);
  ts = ingenuo - offsetDoFuso(ts, timeZone);
  return new Date(ts).toISOString();
}

/** ISO em UTC → `2026-12-14T00:00`, para o campo da tela. */
export function isoParaLocal(iso: string, timeZone = "America/Sao_Paulo"): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts + offsetDoFuso(ts, timeZone));
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${dois(d.getUTCMonth() + 1)}-${dois(d.getUTCDate())}T${dois(d.getUTCHours())}:${dois(d.getUTCMinutes())}`;
}

export function depoisDoReset(s: State): State {
  const r = resetDe(s);
  const base = semArquivados(s);
  if (!r) return base;
  const corte = r.em;
  const deals = base.deals.filter((d) => (d.createdAt || "") >= corte);
  const ids = new Set(deals.map((d) => d.id));
  return {
    ...base,
    deals,
    meetings: base.meetings.filter((m) => ids.has(m.dealId)),
    tasks: base.tasks.filter((t) => !t.dealId || ids.has(t.dealId)),
    followups: (base.followups || []).filter((f) => !f.dealId || ids.has(f.dealId)),
  };
}
