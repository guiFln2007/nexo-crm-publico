// A folha da equipe: quem recebe, quanto, quando e se já foi pago.
//
// Isto é a tela mais sensível do CRM. Salário e chave Pix não são "mais um
// campo": são o dado que ninguém além de quem administra pode ver, nem de
// relance, nem numa exportação, nem num log. A regra de acesso mora em três
// lugares e os três param no mesmo ponto — `lib/telas.ts` (menu e gate do
// servidor), `visibleState` (o documento que o navegador recebe) e a rota.
//
// O VALOR DO MÊS tem duas partes, e elas vêm de origens diferentes de
// propósito:
//
//   - o SALÁRIO FIXO é cadastrado aqui, e pode ser zero (o closer que vive de
//     comissão, por exemplo);
//   - a COMISSÃO é calculada por `lib/comissao.ts`, a MESMA função que o
//     Desempenho usa. Nada aqui recalcula divisão de venda: se a regra mudar,
//     ela muda num lugar só, e as duas telas mudam juntas. Uma folha que
//     discorda do Desempenho é uma conversa difícil com quem trabalhou.
//
// Quem recebe NÃO É SÓ QUEM USA O CRM. O editor de vídeo e o suporte entram na
// folha sem ter login — por isso a pessoa da folha tem id próprio, e o vínculo
// com a conta do CRM (`memberId`) é opcional.
import type { Actor } from "./crm";

/** Uma pessoa na folha. Pode ou não ter conta no CRM. */
export type PessoaDaFolha = {
  id: string;
  nome: string;
  /** Texto livre: "Editor", "Suporte", "Closer". Não é o papel do CRM. */
  funcao: string;
  /** Vínculo com a conta, quando existe. É por ele que a comissão entra. */
  memberId?: string;
  /** Em centavos. Zero é válido: quem vive de comissão. */
  salarioCents: number;
  /** 1 a 31. Mês que não tem o dia paga no último — ver `diaDoPagamento`. */
  diaPagamento: number;
  /** Chave Pix ou qualquer forma combinada. Texto livre, e nunca sai daqui. */
  pix: string;
  observacao: string;
  ativo: boolean;
  criadoEm: string;
};

/** Que alguém foi pago num mês. O valor fica congelado aqui. */
export type PagamentoFeito = {
  pessoaId: string;
  /** "2026-12". */
  mes: string;
  pagoEm: string;
  porId: string;
  porNome: string;
  /** O que foi pago, em centavos: o combinado na hora, não o recalculado. */
  valorCents: number;
  /** As duas partes, para o histórico explicar o total. */
  salarioCents: number;
  comissaoCents: number;
};

export type Folha = {
  /** O lembrete por e-mail está ligado? Nasce DESLIGADO. */
  lembreteLigado: boolean;
  /** Quem recebe o lembrete. Vazio significa "os sócios da divisão". */
  destinatarios: string[];
  pessoas: PessoaDaFolha[];
  pagos: PagamentoFeito[];
};

export const folhaVazia = (): Folha => ({ lembreteLigado: false, destinatarios: [], pessoas: [], pagos: [] });

/** Só quem administra. É a mesma pergunta de `ehAdmin`, repetida aqui de propósito. */
export const podeVerFolha = (a: Actor) => a.isOwner || a.role === "Administrador";

/**
 * O DIA do pagamento num mês concreto.
 *
 * Quem recebe dia 31 recebe dia 28 em fevereiro, e dia 30 em abril: o dia
 * cadastrado é uma intenção, e o mês é que decide. Sem isto, "dia 31" em
 * fevereiro viraria 3 de março pelo rollover do `Date` — pagar depois do
 * combinado por causa de aritmética de calendário.
 */
export function diaDoPagamento(mes: string, dia: number): string {
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const escolhido = Math.min(Math.max(1, Math.floor(dia) || 1), ultimo);
  return `${mes}-${String(escolhido).padStart(2, "0")}`;
}

/** O mês de uma data ISO, no fuso da operação. */
export const mesDe = (iso: string, timeZone = "America/Sao_Paulo") =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(new Date(iso));

export type LinhaDaFolha = {
  pessoa: PessoaDaFolha;
  salarioCents: number;
  comissaoCents: number;
  totalCents: number;
  /** A data em que esta pessoa recebe NESTE mês. */
  vence: string;
  pago?: PagamentoFeito;
};

/**
 * A folha de um mês: cada pessoa com as duas partes e o total.
 *
 * `comissaoPorMembro` vem de fora, já calculada por `lib/comissao.ts`. Esta
 * função não sabe dividir venda e não deve aprender: ela junta duas parcelas e
 * diz quando vence.
 */
export function montarFolha(opcoes: {
  folha: Folha;
  mes: string;
  comissaoPorMembro: Map<string, number>;
}): LinhaDaFolha[] {
  const { folha, mes, comissaoPorMembro } = opcoes;
  return folha.pessoas
    .filter((p) => p.ativo)
    .map((pessoa) => {
      const comissaoCents = pessoa.memberId ? comissaoPorMembro.get(pessoa.memberId) ?? 0 : 0;
      const salarioCents = Math.max(0, Math.round(pessoa.salarioCents || 0));
      return {
        pessoa,
        salarioCents,
        comissaoCents,
        totalCents: salarioCents + comissaoCents,
        vence: diaDoPagamento(mes, pessoa.diaPagamento),
        pago: folha.pagos.find((x) => x.pessoaId === pessoa.id && x.mes === mes),
      };
    })
    .sort((a, b) => a.vence.localeCompare(b.vence) || a.pessoa.nome.localeCompare(b.pessoa.nome, "pt-BR"));
}

/** O topo da aba: total, pago, falta. */
export function resumoDaFolha(linhas: LinhaDaFolha[]) {
  const totalCents = linhas.reduce((n, l) => n + l.totalCents, 0);
  /* O que foi PAGO é o valor congelado na marcação, e não o total de hoje: a
     comissão de um mês aberto ainda sobe, e somar o valor novo faria "já pago"
     crescer sozinho depois de a transferência ter sido feita. */
  const pagoCents = linhas.filter((l) => l.pago).reduce((n, l) => n + (l.pago!.valorCents ?? 0), 0);
  return {
    pessoas: linhas.length,
    totalCents,
    pagoCents,
    aPagarCents: Math.max(0, totalCents - pagoCents),
    pendentes: linhas.filter((l) => !l.pago).length,
  };
}

/** Os próximos a receber, do mais perto ao mais longe. Só quem não foi pago. */
export function proximosPagamentos(linhas: LinhaDaFolha[], hoje: string, quantos = 5) {
  return linhas
    .filter((l) => !l.pago && l.vence >= hoje)
    .sort((a, b) => a.vence.localeCompare(b.vence))
    .slice(0, quantos);
}

/**
 * Quem deve receber lembrete HOJE, e por quê.
 *
 * Dois gatilhos: o dia do pagamento, e dois dias antes. O de dois dias antes é
 * o que serve para alguma coisa — no dia, quem não separou o dinheiro já está
 * atrasado.
 */
export function lembretesDoDia(linhas: LinhaDaFolha[], hoje: string): { linha: LinhaDaFolha; quando: "hoje" | "em2dias" }[] {
  const doisDias = new Date(Date.parse(`${hoje}T12:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10);
  const fora: { linha: LinhaDaFolha; quando: "hoje" | "em2dias" }[] = [];
  for (const linha of linhas) {
    if (linha.pago) continue;
    if (linha.vence === hoje) fora.push({ linha, quando: "hoje" });
    else if (linha.vence === doisDias) fora.push({ linha, quando: "em2dias" });
  }
  return fora;
}

/**
 * A CHAVE do lembrete: uma por pessoa, por mês, por gatilho.
 *
 * É ela que impede o cron de um minuto mandar sessenta e-mails por hora: a
 * fila de `lib/email.ts` recusa chave repetida com `INSERT OR IGNORE`, e o
 * único lugar onde dois isolates concordam é o banco.
 */
export const chaveDoLembrete = (pessoaId: string, mes: string, quando: "hoje" | "em2dias") =>
  `folha:${mes}:${pessoaId}:${quando}`;

/**
 * Para quem o lembrete vai.
 *
 * O padrão são os sócios da divisão — eles são os donos do dinheiro. A aba
 * deixa trocar, e o que a aba disser manda.
 */
export function destinatariosDoLembrete(folha: Folha, socios: { email?: string }[]): string[] {
  const escolhidos = folha.destinatarios.map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (escolhidos.length) return [...new Set(escolhidos)];
  return [...new Set(socios.map((s) => (s.email || "").trim().toLowerCase()).filter(Boolean))];
}
