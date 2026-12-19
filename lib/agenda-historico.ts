// O histórico de quem mexeu na agenda, e o caminho de volta.
//
// A agenda é a única tela em que um clique errado apaga trabalho de outra
// pessoa: o dono pode editar a agenda de qualquer closer, e um gesto na grade
// reescreve o dia da semana INTEIRO. Quando isso acontece, não adianta saber
// "mudou" — é preciso saber o que havia antes, para repor.
//
// Por isso cada mudança guarda o ESTADO ANTERIOR do que ela alcança, e não a
// diferença: as regras daquele dia da semana e as exceções daquela data,
// inteiras, como estavam. Desfazer é repor esse retrato. Não depende de
// inverter a operação, que é onde esse tipo de código erra — subtrair uma
// faixa que já estava subtraída, religar algo que outra pessoa desligou no
// meio tempo.
//
// A linha de histórico é UMA escrita por gesto humano. O D1 cobra linha
// escrita, mas gesto humano é raro por natureza; o que não pode é histórico
// por sondagem.
import { db } from "@/lib/d1";

export type Faixa = { inicio: string; fim: string };
export type ExcecaoCrua = { tipo: string; inicio: string | null; fim: string | null };

/** O retrato do que a mudança alcança, antes dela. */
export type Retrato = {
  /** Dia da semana (0–6) cujas regras foram lidas. */
  dia: number;
  /** Data (AAAA-MM-DD) cujas exceções foram lidas. */
  data: string;
  regras: Faixa[];
  excecoes: ExcecaoCrua[];
};

export type LinhaHistorico = {
  id: string;
  memberId: string;
  membroNome: string;
  atorNome: string;
  acao: string;
  resumo: string;
  criadoEm: string;
  desfeitoEm: string | null;
  /** `false` quando outra mudança posterior já passou por cima deste retrato. */
  podeDesfazer: boolean;
};

export const TABELA_HISTORICO =
  `CREATE TABLE IF NOT EXISTS agenda_historico (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    membro_nome TEXT NOT NULL,
    ator_id TEXT NOT NULL,
    ator_nome TEXT NOT NULL,
    acao TEXT NOT NULL,
    resumo TEXT NOT NULL,
    dia INTEGER NOT NULL,
    data TEXT NOT NULL,
    antes TEXT NOT NULL,
    desfeito_em TEXT,
    desfeito_por TEXT,
    criado_em TEXT NOT NULL)`;
export const INDICE_HISTORICO =
  "CREATE INDEX IF NOT EXISTS agenda_historico_idx ON agenda_historico (member_id, criado_em)";

/** Lê o retrato do escopo que a mudança vai tocar, numa ida só ao banco. */
export async function retratar(memberId: string, dia: number, data: string): Promise<Retrato> {
  const [regras, excecoes] = await db().batch<Faixa | ExcecaoCrua>([
    db().prepare("SELECT inicio, fim FROM agenda_regras WHERE member_id = ? AND dia = ? ORDER BY inicio").bind(memberId, dia),
    db().prepare("SELECT tipo, inicio, fim FROM agenda_excecoes WHERE member_id = ? AND data = ? ORDER BY inicio").bind(memberId, data),
  ]);
  return {
    dia, data,
    regras: (regras.results ?? []) as Faixa[],
    excecoes: (excecoes.results ?? []) as ExcecaoCrua[],
  };
}

/** Os dois retratos são iguais? Mudança que não mudou nada não vira linha. */
export function mesmoRetrato(a: Retrato, b: Retrato) {
  const chave = (r: Retrato) => JSON.stringify([
    r.regras.map((f) => [f.inicio, f.fim]),
    r.excecoes.map((e) => [e.tipo, e.inicio, e.fim]),
  ]);
  return chave(a) === chave(b);
}

export async function registrar(linha: {
  memberId: string; membroNome: string; atorId: string; atorNome: string;
  acao: string; resumo: string; antes: Retrato; agora: string;
}) {
  await db().prepare(
    `INSERT INTO agenda_historico
      (id, member_id, membro_nome, ator_id, ator_nome, acao, resumo, dia, data, antes, criado_em)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    crypto.randomUUID(), linha.memberId, linha.membroNome, linha.atorId, linha.atorNome,
    linha.acao, linha.resumo, linha.antes.dia, linha.antes.data, JSON.stringify(linha.antes), linha.agora,
  ).run();
}

type Bruta = {
  id: string; member_id: string; membro_nome: string; ator_nome: string; acao: string;
  resumo: string; dia: number; data: string; desfeito_em: string | null; criado_em: string;
};

/**
 * As últimas mudanças das agendas que a pessoa pode ver.
 *
 * `podeDesfazer` é falso quando já houve OUTRA mudança depois desta no mesmo
 * escopo (mesmo closer, mesmo dia da semana e mesma data): repor um retrato
 * velho por cima apagaria o que veio depois sem avisar. Nesse caso o caminho é
 * desfazer da mais nova para a mais antiga, que é como a lista é lida.
 */
export async function listar(memberIds: string[], limite = 30): Promise<LinhaHistorico[]> {
  if (!memberIds.length) return [];
  const marcas = memberIds.map(() => "?").join(",");
  const { results } = await db().prepare(
    `SELECT id, member_id, membro_nome, ator_nome, acao, resumo, dia, data, desfeito_em, criado_em
       FROM agenda_historico WHERE member_id IN (${marcas})
       ORDER BY criado_em DESC LIMIT ?`,
  ).bind(...memberIds, limite).all<Bruta>();

  const vistos = new Set<string>();
  return (results ?? []).map((r) => {
    const escopo = `${r.member_id}|${r.dia}|${r.data}`;
    const maisNova = !vistos.has(escopo);
    /* Linha já desfeita não tranca a anterior: desfazer a mais nova devolve o
       estado que a anterior tinha deixado, então a anterior volta a ser o
       próximo passo possível. É o que faz a corrente funcionar de cima para
       baixo. */
    if (!r.desfeito_em) vistos.add(escopo);
    return {
      id: r.id, memberId: r.member_id, membroNome: r.membro_nome, atorNome: r.ator_nome,
      acao: r.acao, resumo: r.resumo, criadoEm: r.criado_em, desfeitoEm: r.desfeito_em,
      podeDesfazer: !r.desfeito_em && maisNova,
    };
  });
}

/**
 * Repõe o retrato guardado na linha e marca a linha como desfeita.
 *
 * O retrato volta inteiro: apaga o que existe hoje no escopo e grava o que
 * havia. Por isso a reposição é idempotente — desfazer duas vezes dá no mesmo
 * — e por isso ela recusa uma linha que já tenha outra por cima.
 */
export async function desfazer(id: string, podeMexerEm: (memberId: string) => boolean, atorNome: string, agora: string) {
  const linha = await db().prepare(
    "SELECT id, member_id, membro_nome, dia, data, antes, desfeito_em, criado_em FROM agenda_historico WHERE id = ?",
  ).bind(id).first<{ id: string; member_id: string; membro_nome: string; dia: number; data: string; antes: string; desfeito_em: string | null; criado_em: string }>();
  if (!linha) return { erro: "Essa mudança não está mais no histórico." as const };
  if (!podeMexerEm(linha.member_id)) return { erro: "Você só desfaz mudanças na sua agenda." as const };
  if (linha.desfeito_em) return { erro: "Essa mudança já foi desfeita." as const };

  const posterior = await db().prepare(
    `SELECT id FROM agenda_historico WHERE member_id = ? AND dia = ? AND data = ?
       AND criado_em > ? AND desfeito_em IS NULL LIMIT 1`,
  ).bind(linha.member_id, linha.dia, linha.data, linha.criado_em).first<{ id: string }>();
  if (posterior) return { erro: "Há uma mudança mais nova neste mesmo dia. Desfaça ela primeiro." as const };

  const antes = JSON.parse(linha.antes) as Retrato;
  const comandos = [
    db().prepare("DELETE FROM agenda_regras WHERE member_id = ? AND dia = ?").bind(linha.member_id, linha.dia),
    db().prepare("DELETE FROM agenda_excecoes WHERE member_id = ? AND data = ?").bind(linha.member_id, linha.data),
    ...antes.regras.map((f) => db().prepare(
      "INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (?,?,?,?,?,?)",
    ).bind(crypto.randomUUID(), linha.member_id, linha.dia, f.inicio, f.fim, agora)),
    ...antes.excecoes.map((e) => db().prepare(
      "INSERT INTO agenda_excecoes (id,member_id,data,tipo,inicio,fim,criado_em) VALUES (?,?,?,?,?,?,?)",
    ).bind(crypto.randomUUID(), linha.member_id, antes.data, e.tipo, e.inicio, e.fim, agora)),
    db().prepare("UPDATE agenda_historico SET desfeito_em = ?, desfeito_por = ? WHERE id = ?")
      .bind(agora, atorNome, linha.id),
  ];
  await db().batch(comandos);
  return { ok: true as const, membro: linha.membro_nome, dia: linha.dia, data: antes.data };
}
