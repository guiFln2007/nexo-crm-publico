// O que aconteceu na call.
//
// Toda call termina em um de três lugares: fechou (WIN), não fechou (LOSS) ou
// ficou de retomar (FUP). O closer responde isso uma vez, logo depois da call,
// e esse registro é a matéria-prima de duas coisas: a coluna em que o card
// para e o ranking de motivo por closer nas Métricas.
//
// **O WIN PEDE O VALOR, e esse valor é PROVISÓRIO.**
//
// A regra andou de um extremo ao outro e parou no meio, e vale contar por quê.
// No começo o WIN exigia o financeiro inteiro (forma de pagamento, vencimento),
// e isso empurrava o closer a inventar "Pix, vence hoje" só para mover o card.
// Em 20/11 o valor saiu de vez — e aí o WIN não tinha dinheiro nenhum: em
// 02/12 um lead fechou com `value: 0` e a comissão de todo mundo naquele card
// deu zero, porque a venda da plataforma ainda não tinha chegado e nunca
// chegou. Fechamento sem número não serve para decidir nada.
//
// Agora o closer informa SÓ O VALOR, que é o que ele sabe ao desligar, e o
// CRM trata esse número como provisório:
//
//   - ele conta na hora nas métricas (`valorDoWin` em `lib/metricas.ts` usa o
//     valor do card quando não há venda vinculada);
//   - o card diz "aguardando confirmação da plataforma";
//   - quando a venda da TMB ou da Cakto se vincula ao lead, ELA passa a valer
//     — a mesma `valorDoWin` prefere a venda, então nada conta duas vezes;
//   - se os dois números divergirem, os DOIS ficam guardados e o card mostra a
//     diferença para o dono;
//   - passados `DIAS_PARA_CONFIRMAR` sem venda, o card avisa "venda não
//     confirmada".
//
// O que continua fora do WIN é o resto do financeiro: forma de pagamento e
// vencimento se registram em Leads, no "Adicionar venda", ou chegam da
// plataforma.

export const MOTIVOS_WIN = [
  "Entendeu o método",
  "Confiança no acompanhamento",
  "Urgência de resultado",
  "Prova social / case",
  "Condição de pagamento",
  "Outro",
] as const;

export const MOTIVOS_LOSS = [
  "Preço",
  "Sem caixa",
  "Momento",
  "Não é o perfil",
  "Não compareceu",
  "Foi pro concorrente",
  "Outro",
] as const;

/**
 * O que dá para fechar numa call.
 *
 * O downsell existe porque o closer que não fecha a mentoria às vezes fecha o
 * low ticket na mesma conversa. Separar os dois aqui é o que permite as
 * Métricas lerem valor e quantidade de cada um, e a taxa de downsell por
 * closer — com um campo de texto livre isso viraria "Mentoria", "mentoria",
 * "Mentoria AdsBorba" e nenhum ranking fecharia.
 */
export const PRODUTOS_CALL = ["Mentoria AdsBorba", "Low Ticket Global (downsell)"] as const;
export const PRODUTO_PADRAO = PRODUTOS_CALL[0];
export const EH_DOWNSELL = (produto?: string) => produto === PRODUTOS_CALL[1];

export type ResultadoCall = "won" | "lost" | "followup";

export const RESULTADOS: { id: ResultadoCall; rotulo: string; descricao: string }[] = [
  { id: "won", rotulo: "WIN", descricao: "Fechou na call" },
  { id: "lost", rotulo: "LOSS", descricao: "Não vai fechar" },
  { id: "followup", rotulo: "FUP", descricao: "Ficou de retomar" },
];

export const motivosDe = (resultado: ResultadoCall): readonly string[] =>
  resultado === "won" ? MOTIVOS_WIN : resultado === "lost" ? MOTIVOS_LOSS : [];

/**
 * O motivo final, já resolvendo o "Outro".
 *
 * Guardar literalmente "Outro" no card perderia a informação justo no caso em
 * que ela é nova — e motivo novo é o que vira item da lista no mês seguinte.
 */
export function motivoFinal(resultado: ResultadoCall, escolhido: string, outro: string): string {
  const lista = motivosDe(resultado);
  if (!lista.length) return "";
  if (!lista.includes(escolhido)) return "";
  if (escolhido !== "Outro") return escolhido;
  const livre = outro.trim().slice(0, 120);
  return livre ? `Outro · ${livre}` : "";
}

/**
 * Um WIN que ainda não tem venda lançada. É o que o Financeiro cobra.
 *
 * `vendaRegistrada` vem do próprio card e tem a última palavra: a lista de
 * vendas chega VAZIA para quem não vê dinheiro (`visibleState`), e sem esse
 * campo o selo "Venda a registrar" nunca saía da tela do closer — nem depois
 * de ele mesmo ter lançado a venda.
 */
export const vendaPendente = (
  deal: { id: string; stage: string; vendaRegistrada?: boolean },
  sales: { dealId: string; status: string }[],
) => deal.stage === "won" && !deal.vendaRegistrada
  && !sales.some((v) => v.dealId === deal.id && v.status === "Ativa");

/**
 * Quantos dias um WIN pode ficar sem a venda da plataforma antes de virar
 * pergunta.
 *
 * Sete porque é o prazo em que uma venda de verdade aparece: webhook na hora,
 * sondagem de minuto em minuto, busca rápida de 48 h e reconciliação diária.
 * Passado isso, ou a venda foi por fora (e alguém precisa lançar na mão), ou o
 * fechamento não se confirmou — e as duas coisas pedem uma pessoa olhando.
 */
export const DIAS_PARA_CONFIRMAR = 7;

/** Em que pé está o dinheiro de um card em WIN. */
export type EstadoDoValor =
  | { tipo: "sem-valor" }
  | { tipo: "aguardando"; valorCents: number; desde: string }
  | { tipo: "nao-confirmada"; valorCents: number; desde: string; dias: number }
  | { tipo: "confirmada"; valorCents: number }
  | { tipo: "divergente"; valorCents: number; declaradoCents: number; diferencaCents: number };

/**
 * O estado do valor de um WIN, para o card dizer a verdade em uma frase.
 *
 * `vendaCents` é o que a plataforma informou (zero quando não há venda
 * vinculada); `declaradoCents` e `declaradoEm` são o que o closer digitou na
 * call. A ordem das perguntas importa: venda que chegou manda sempre, e só
 * depois dela se olha o relógio do provisório.
 */
export function estadoDoValor(opcoes: {
  declaradoCents?: number;
  declaradoEm?: string;
  vendaCents: number;
  agora?: number;
}): EstadoDoValor {
  const declarado = Math.max(0, Math.round(opcoes.declaradoCents ?? 0));
  const venda = Math.max(0, Math.round(opcoes.vendaCents));
  if (venda > 0) {
    /* A venda da plataforma é o número que vale. Guardar o declarado ao lado
       não é preciosismo: divergência grande costuma ser venda parcelada
       lançada pelo valor cheio, ou desconto que o closer deu e não contou. */
    const diferenca = declarado - venda;
    if (declarado > 0 && diferenca !== 0) {
      return { tipo: "divergente", valorCents: venda, declaradoCents: declarado, diferencaCents: diferenca };
    }
    return { tipo: "confirmada", valorCents: venda };
  }
  if (!declarado || !opcoes.declaradoEm) return { tipo: "sem-valor" };
  const desde = Date.parse(opcoes.declaradoEm);
  if (!Number.isFinite(desde)) return { tipo: "aguardando", valorCents: declarado, desde: opcoes.declaradoEm };
  const dias = Math.floor(((opcoes.agora ?? Date.now()) - desde) / 86_400_000);
  if (dias >= DIAS_PARA_CONFIRMAR) {
    return { tipo: "nao-confirmada", valorCents: declarado, desde: opcoes.declaradoEm, dias };
  }
  return { tipo: "aguardando", valorCents: declarado, desde: opcoes.declaradoEm };
}
