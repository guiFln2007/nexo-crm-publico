// A agenda com que um closer COMEÇA: tudo aberto.
//
// A decisão (08/12) é que o SDR possa marcar em qualquer horário desde o
// primeiro dia, e o closer feche o que não quiser. O contrário — closer nasce
// sem nada e vai abrindo — deixava o SDR olhando uma grade vazia e sem saber
// se era agenda cheia ou agenda não preenchida.
//
// SÃO SETE REGRAS SEMANAIS, E NENHUM CRON.
//
// Uma regra de `agenda_regras` não tem prazo: `dia = 2, 00:00–24:00` vale toda
// terça, para sempre. Então 24h x 7 dias são sete linhas por pessoa, gravadas
// uma vez. A ideia de "preencher sempre os próximos 30 dias e renovar" só faz
// sentido num modelo que guarda disponibilidade por DATA (as exceções), e ali
// ela seria pior do que inútil: toda renovação reabriria o horário que o
// closer tivesse fechado, porque o fechamento dele é a ausência da faixa — e
// ausência é o que a renovação preenche de volta. Trinta linhas por closer por
// dia, reescritas para desfazer a vontade de quem usa o CRM.
//
// `00:00–24:00` cobre a madrugada e o fim de semana. O `24:00` é o fim que
// FECHA o dia, a forma que `HORA_FIM_VALIDA` aceita só no fim de faixa — sem
// ele o último bloco (23:30) é descartado em silêncio por `unir`.
import { db } from "@/lib/d1";
import type { Regra } from "@/lib/agenda-regras";
import { funcaoDe, type Funcao, type Role } from "@/lib/crm";

/** 00:00 às 24:00, nos sete dias. */
export const AGENDA_ABERTA: { dia: number; inicio: string; fim: string }[] =
  [0, 1, 2, 3, 4, 5, 6].map((dia) => ({ dia, inicio: "00:00", fim: "24:00" }));

/** A agenda desta pessoa está vazia? */
export const semNenhumHorario = (regras: Pick<Regra, "dia">[]) => regras.length === 0;

/**
 * Abre a agenda de quem AINDA NÃO TEM NENHUMA.
 *
 * A guarda é a parte que importa. Quem já tem regra montou a grade dela — o
 * almoço recortado, o sábado de fora, a sexta até mais tarde — e o fora da
 * faixa não é dado: é ausência. Sobrescrever apagaria essa escolha sem deixar
 * rastro de que havia uma. Por isso aqui só semeia o vazio; abrir por cima de
 * uma grade existente é decisão de quem administra, e passa por
 * `scripts/abrir-agenda-24h.mjs`, que guarda o retrato de antes.
 *
 * Devolve quantas regras gravou — zero quando a pessoa já tinha agenda.
 */
export async function abrirAgendaSeVazia(memberId: string, agora: string): Promise<number> {
  const tem = await db().prepare("SELECT 1 AS ok FROM agenda_regras WHERE member_id = ? LIMIT 1")
    .bind(memberId).first<{ ok: number }>();
  if (tem) return 0;
  await db().batch(AGENDA_ABERTA.map((r) => db().prepare(
    "INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (?,?,?,?,?,?)",
  ).bind(crypto.randomUUID(), memberId, r.dia, r.inicio, r.fim, agora)));
  return AGENDA_ABERTA.length;
}

/**
 * Abre a agenda de quem ACABOU DE VIRAR CLOSER.
 *
 * Três caminhos levam a isso, e os três têm de passar por aqui: a pessoa nova
 * criada no formulário da Equipe, a que já estava no CRM e ganhou acesso, e a
 * que era SDR e foi promovida. Promoção é o caminho que escapa com mais
 * facilidade — a pessoa não é nova, ninguém pensa em agenda, e ela aparece
 * para o SDR com a grade vazia.
 *
 * Compara as duas listas em vez de olhar só a nova: quem já era closer antes
 * não é tocado, mesmo que a agenda dele esteja vazia de propósito (closer que
 * fechou tudo é um closer que fechou tudo, não um closer sem agenda).
 */
export async function abrirAgendaDeCloserNovo(
  antes: { id: string; role: Role; funcao?: Funcao; active?: boolean }[],
  depois: { id: string; role: Role; funcao?: Funcao; active?: boolean }[],
  agora: string,
): Promise<{ memberId: string; regras: number }[]> {
  const eraCloser = new Set(antes.filter((m) => m.active !== false && funcaoDe(m) === "Closer").map((m) => m.id));
  const abertas: { memberId: string; regras: number }[] = [];
  for (const m of depois) {
    if (m.active === false || funcaoDe(m) !== "Closer" || eraCloser.has(m.id)) continue;
    const regras = await abrirAgendaSeVazia(m.id, agora);
    if (regras) abertas.push({ memberId: m.id, regras });
  }
  return abertas;
}
