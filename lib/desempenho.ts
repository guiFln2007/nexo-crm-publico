// Desempenho da equipe: uma tabela de closers e uma de SDRs.
//
// A DIFERENÇA PARA `lib/metricas` É A FORMA DE CONTAR, e é ela que justifica
// este arquivo existir.
//
// `metricas` olha a COLUNA ATUAL do card: quantos estão hoje em WIN, quantos
// estão hoje em Call feita. Serve para ver o quadro agora, e é inútil para
// cobrar: um card que teve a call na segunda e virou WIN na quarta sai da
// conta de "calls feitas" na quarta — o closer trabalha e o número dele
// diminui.
//
// Aqui a contagem é pelo HISTÓRICO do card, na data do evento. Card que passou
// por "Call feita" conta como call feita naquele dia, para sempre, mesmo que
// depois tenha ido para WIN, LOSS ou para a lixeira. É o mesmo princípio de um
// extrato: o que aconteceu não desaparece porque o saldo mudou.
//
// De onde sai cada passagem (todas as frases que `lib/commands.ts` escreve
// quando muda `d.stage`, e só elas):
//   - "Movido de X para Y."            arrastar o card, ou trocar no seletor
//   - "<regra>: movido de X para FUP." automação que empurra para follow-up
//   - "Call agendada para <data>."     criar a reunião move para Call agendada
//   - "Reunião realizada."             marcar presença move para Call feita
//   - "Call fechada: <motivo>."        o "como foi a call" que termina em WIN
//   - "Call perdida: <motivo>."        o mesmo, terminando em LOSS
//   - "Follow-up marcado para <data>." o mesmo, terminando em FUP
//   - "Call devolvida ao SDR: ..."     volta para Marcando call
//   - "Lead restaurado em X."          saiu da lixeira
//
// As três do "como foi a call" são o caminho PRINCIPAL do closer: ele responde
// o modal e o CRM move o card sozinho, sem passar por "Movido". Ler só
// "Movido" deixaria de fora quase todo WIN da operação.
//
// O texto é o que existe: o histórico do card é uma lista de frases
// (`Activity.text`), não uma tabela de eventos. Ler frase é frágil, então o
// reconhecimento está num lugar só, testado, e qualquer frase nova aparece em
// `naoReconhecidas` em vez de sumir calada.
import { funcaoDe, STAGES } from "./crm";
import { calcularComissoes } from "./comissao";
import type { Comissoes, VendaParaComissao } from "./comissao";
import type { Deal, Meeting, Stage, State } from "./crm";
import { noShowDaCall } from "./no-show";

export type Periodo = { de: string; ate: string; operacao?: string };

export type LinhaCloser = {
  id: string; nome: string;
  callsRecebidas: number; callsFeitas: number; noShow: number;
  /** No-show sobre calls recebidas, em %. */
  taxaNoShow: number;
  wins: number; losses: number; fups: number;
  conversao: number;
  liquidoCents: number;
  /** O que ela ganha nas vendas da janela (`lib/comissao.ts`). */
  comissaoCents: number;
};

export type LinhaSdr = {
  id: string; nome: string;
  conversas: number; callsMarcadas: number; taxaAgendamento: number;
  callsFeitas: number; comparecimento: number;
  /** As calls dele em que o lead não apareceu, e a taxa sobre as marcadas. */
  noShow: number; taxaNoShow: number;
  wins: number; fups: number; losses: number; conversao: number;
  comissaoCents: number;
};

/** Um lead numa das contagens, para a tela de detalhe conferir na mão. */
export type Item = { dealId: string; contato: string; em: string; valorCents: number };

export type Desempenho = {
  periodo: Periodo;
  closers: LinhaCloser[];
  sdrs: LinhaSdr[];
  /** chave = `${papel}:${pessoaId}:${metrica}` */
  detalhe: Record<string, Item[]>;
  naoReconhecidas: string[];
  /** Venda por venda, para a tela de Comissões conferir na mão. */
  comissoes: Comissoes;
};

const ms = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
const dentro = (v: string | null | undefined, de: number, ate: number) => {
  const t = ms(v);
  return Number.isFinite(t) && t >= de && t <= ate;
};
const pct = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : 0);

const NOME_DA_ETAPA = new Map<string, Stage>(STAGES.map((s) => [s.name.toLowerCase(), s.id as Stage]));

/**
 * As passagens de um card pelas colunas, em ordem, lidas do histórico.
 *
 * O histórico é empilhado do mais novo para o mais antigo (`unshift`), então é
 * percorrido de trás para a frente.
 *
 * A criação do card NÃO conta como passagem. Lead que nasce de uma compra
 * nasce em WIN, sem call e sem closer; contar isso como vitória de alguém
 * creditaria à equipe uma venda que entrou pelo checkout sozinha.
 *
 * O histórico guarda no máximo 200 linhas por card. Card com mais movimento do
 * que isso perde o começo — na prática, só o começo, e são as linhas mais
 * antigas, que já saíram de qualquer janela que esta tela mostra.
 */
export function passagens(d: Deal, desconhecidas?: Set<string>): { stage: Stage; at: string }[] {
  const saida: { stage: Stage; at: string }[] = [];
  const lista = [...(d.history ?? [])].reverse();

  for (const a of lista) {
    const texto = String(a.text ?? "");
    // "movido ... para X." — sem âncora no começo, porque a automação escreve
    // o nome da regra antes ("Sem resposta 24h: movido de Em conversa para FUP.").
    const movido = /movido (?:de .+? )?para (.+?)\./i.exec(texto);
    if (movido) {
      const alvo = NOME_DA_ETAPA.get(movido[1].trim().toLowerCase());
      if (alvo) saida.push({ stage: alvo, at: a.at });
      else desconhecidas?.add(texto.slice(0, 60));
      continue;
    }
    // O "como foi a call": três respostas, três colunas, e nenhuma delas passa
    // por "Movido".
    if (/^Call fechada:/i.test(texto)) { saida.push({ stage: "won", at: a.at }); continue; }
    if (/^Call perdida:/i.test(texto)) { saida.push({ stage: "lost", at: a.at }); continue; }
    if (/^Follow-up marcado para /i.test(texto)) { saida.push({ stage: "followup", at: a.at }); continue; }
    // Agendar a call move o card para "Call agendada"; marcar presença, para
    // "Call feita"; devolver ao SDR, de volta para "Marcando call".
    if (/^Call agendada para /i.test(texto)) { saida.push({ stage: "scheduled", at: a.at }); continue; }
    if (/^Reuni[aã]o realizada\./i.test(texto)) { saida.push({ stage: "callDone", at: a.at }); continue; }
    if (/^Call devolvida ao SDR:/i.test(texto)) { saida.push({ stage: "booking", at: a.at }); continue; }
    const restaurado = /^Lead restaurado em (.+?)\./i.exec(texto);
    if (restaurado) {
      const volta = NOME_DA_ETAPA.get(restaurado[1].trim().toLowerCase());
      if (volta) saida.push({ stage: volta, at: a.at });
      continue;
    }
  }
  return saida;
}

/** Quantas vezes o card entrou nesta coluna dentro da janela. */
const entrou = (passos: { stage: Stage; at: string }[], stage: Stage, de: number, ate: number) =>
  passos.filter((p) => p.stage === stage && dentro(p.at, de, ate));

/**
 * O desempenho da equipe no período.
 *
 * `vendas` são as vendas das plataformas já amarradas a um lead: só elas
 * dizem o LÍQUIDO, que é o número que interessa para o closer — bruto inclui
 * taxa e coprodução, que nunca foram dele.
 */
export function calcularDesempenho(
  state: State,
  /* `netCents` é a fatia do dono, e é o que a coluna "Líquido" sempre mostrou.
     `operacaoCents` é o CAIXA DA OPERAÇÃO (net + partner), que é a base da
     comissão — o mesmo número do card de caixa do dashboard. São dois campos
     porque são dois números diferentes na mesma venda, e trocar um pelo outro
     em silêncio mudaria dinheiro na tela de alguém. */
  vendas: { saleId?: string; dealId: string | null; netCents: number; operacaoCents?: number; paidAt: string | null }[],
  periodo: Periodo,
  /* A comissão calculada POR FORA, quando quem chama tem um estado diferente
     para ela. É o caso de produção: as CONTAGENS respeitam o reset das métricas
     (lead de antes do início da operação não é mérito de ninguém), mas o
     DINHEIRO não — comissão é o que alguém recebe, e um corte de data que
     esconde contagem não pode esconder pagamento. Sem isto, a conta sai do
     mesmo estado das contagens, que é o que os testes usam. */
  comissoesProntas?: Comissoes,
  /* O relógio, injetável. A conta de no-show no histórico antigo depende do
     "agora" (reunião cancelada DEPOIS da hora marcada), e teste que depende do
     relógio da máquina é teste que passa hoje e falha amanhã. */
  agora = Date.now(),
): Desempenho {
  const de = ms(periodo.de + "T00:00:00.000Z");
  const ate = ms(periodo.ate + "T23:59:59.999Z");
  const naOperacao = <T extends { project?: string }>(x: T) => !periodo.operacao || x.project === periodo.operacao;

  // Card na lixeira continua contando o que JÁ fez. Apagar o passado de quem
  // trabalhou porque o lead foi descartado depois é exatamente o que a
  // contagem por coluna atual fazia de errado.
  const deals = state.deals.filter(naOperacao);
  const porId = new Map(deals.map((d) => [d.id, d]));
  const contato = (d: Deal) => state.contacts.find((c) => c.id === d.contactId)?.name || "Sem nome";
  const nome = (id: string) => state.members.find((m) => m.id === id)?.name || "Sem responsável";

  const naoReconhecidas = new Set<string>();
  const passosDe = new Map<string, { stage: Stage; at: string }[]>();
  for (const d of deals) passosDe.set(d.id, passagens(d, naoReconhecidas));

  // Líquido por lead, somando só o que foi PAGO na janela e não voltou.
  const liquidoPorDeal = new Map<string, number>();
  for (const v of vendas) {
    if (!v.dealId || !porId.has(v.dealId)) continue;
    if (!dentro(v.paidAt, de, ate)) continue;
    liquidoPorDeal.set(v.dealId, (liquidoPorDeal.get(v.dealId) ?? 0) + v.netCents);
  }

  const detalhe: Record<string, Item[]> = {};
  const anotar = (chave: string, d: Deal, em: string) => {
    (detalhe[chave] ??= []).push({ dealId: d.id, contato: contato(d), em, valorCents: liquidoPorDeal.get(d.id) ?? 0 });
  };

  // ---------------------------------------------------------------------
  // Closers
  // ---------------------------------------------------------------------
  //
  // "Calls recebidas" é a reunião MARCADA para ele dentro do período, contada
  // pela hora da call (`start`) e não pela hora em que foi marcada: é a agenda
  // dele naquele período, que é o que ele recebeu para trabalhar.
  const meetings = state.meetings.filter((m) => porId.has(m.dealId));
  const closers = new Map<string, LinhaCloser>();
  const linhaCloser = (id: string) => {
    if (!closers.has(id)) {
      closers.set(id, {
        id, nome: nome(id), callsRecebidas: 0, callsFeitas: 0, noShow: 0, taxaNoShow: 0,
        wins: 0, losses: 0, fups: 0, conversao: 0, liquidoCents: 0, comissaoCents: 0,
      });
    }
    return closers.get(id)!;
  };

  const donoDaCall = (m: Meeting) => m.ownerId || porId.get(m.dealId)?.closerId || "";
  for (const m of meetings) {
    const quem = donoDaCall(m);
    if (!quem || !dentro(m.start, de, ate)) continue;
    const d = porId.get(m.dealId)!;
    linhaCloser(quem).callsRecebidas++;
    anotar(`closer:${quem}:callsRecebidas`, d, m.start);
    if (noShowDaCall(m, d, agora)) { linhaCloser(quem).noShow++; anotar(`closer:${quem}:noShow`, d, m.start); }
  }

  for (const d of deals) {
    const quem = d.closerId;
    if (!quem) continue;
    const passos = passosDe.get(d.id) ?? [];
    for (const p of entrou(passos, "callDone", de, ate)) { linhaCloser(quem).callsFeitas++; anotar(`closer:${quem}:callsFeitas`, d, p.at); }
    for (const p of entrou(passos, "won", de, ate)) { linhaCloser(quem).wins++; anotar(`closer:${quem}:wins`, d, p.at); }
    for (const p of entrou(passos, "lost", de, ate)) { linhaCloser(quem).losses++; anotar(`closer:${quem}:losses`, d, p.at); }
    for (const p of entrou(passos, "followup", de, ate)) { linhaCloser(quem).fups++; anotar(`closer:${quem}:fups`, d, p.at); }
    // Dinheiro: só do WIN dele, e só o que entrou na janela.
    if (entrou(passos, "won", de, ate).length) linhaCloser(quem).liquidoCents += liquidoPorDeal.get(d.id) ?? 0;
  }

  for (const l of closers.values()) {
    /* NO-SHOW É CONTADO, NÃO DEDUZIDO.
       Isto era `callsRecebidas - callsFeitas`, e essa conta mentia para quem
       tem agenda cheia: call marcada para a semana que vem ainda não
       aconteceu, e entrava no número como se o lead tivesse faltado — um
       closer com cinco calls futuras e nenhuma feita aparecia com cinco
       no-shows. Agora a fonte é `noShowDaCall`, que lê o registro do botão
       No-show e, no histórico antigo, a inferência que valia antes dele. */
    l.taxaNoShow = pct(l.noShow, l.callsRecebidas);
    l.conversao = pct(l.wins, l.callsFeitas);
  }

  // ---------------------------------------------------------------------
  // SDRs
  // ---------------------------------------------------------------------
  //
  // O SDR é dono do LEAD, não da call. Então tudo aqui é contado nos leads
  // dele: quantos ele cadastrou, quantos viraram call marcada, quantas dessas
  // calls aconteceram e no que elas terminaram.
  const sdrs = new Map<string, LinhaSdr>();
  const linhaSdr = (id: string) => {
    if (!sdrs.has(id)) {
      sdrs.set(id, {
        id, nome: nome(id), conversas: 0, callsMarcadas: 0, taxaAgendamento: 0,
        callsFeitas: 0, comparecimento: 0, noShow: 0, taxaNoShow: 0,
        wins: 0, fups: 0, losses: 0, conversao: 0, comissaoCents: 0,
      });
    }
    return sdrs.get(id)!;
  };

  for (const d of deals) {
    const quem = d.sdrId;
    if (!quem) continue;
    const passos = passosDe.get(d.id) ?? [];
    if (dentro(d.createdAt, de, ate)) { linhaSdr(quem).conversas++; anotar(`sdr:${quem}:conversas`, d, d.createdAt); }
    for (const p of entrou(passos, "callDone", de, ate)) { linhaSdr(quem).callsFeitas++; anotar(`sdr:${quem}:callsFeitas`, d, p.at); }
    for (const p of entrou(passos, "won", de, ate)) { linhaSdr(quem).wins++; anotar(`sdr:${quem}:wins`, d, p.at); }
    for (const p of entrou(passos, "lost", de, ate)) { linhaSdr(quem).losses++; anotar(`sdr:${quem}:losses`, d, p.at); }
    for (const p of entrou(passos, "followup", de, ate)) { linhaSdr(quem).fups++; anotar(`sdr:${quem}:fups`, d, p.at); }
  }
  // Call marcada conta pela hora em que foi MARCADA (`createdAt`), não pela
  // hora da call: o trabalho do SDR é o agendamento, e ele acontece no dia em
  // que ele marcou, mesmo que a call seja na semana que vem.
  for (const m of meetings) {
    const d = porId.get(m.dealId)!;
    if (!d.sdrId) continue;
    const quando = m.createdAt || m.start;
    if (!dentro(quando, de, ate)) continue;
    linhaSdr(d.sdrId).callsMarcadas++;
    anotar(`sdr:${d.sdrId}:callsMarcadas`, d, quando);
    /* O no-show do SDR é contado na mesma janela da call MARCADA, e não na da
       call que falhou: a taxa dele é "de cada dez que eu marquei, quantos
       apareceram", e trocar a janela no meio faria o numerador e o
       denominador falarem de semanas diferentes. */
    if (noShowDaCall(m, d, agora)) { linhaSdr(d.sdrId).noShow++; anotar(`sdr:${d.sdrId}:noShow`, d, quando); }
  }

  for (const l of sdrs.values()) {
    l.taxaAgendamento = pct(l.callsMarcadas, l.conversas);
    l.comparecimento = pct(l.callsFeitas, l.callsMarcadas);
    l.taxaNoShow = pct(l.noShow, l.callsMarcadas);
    l.conversao = pct(l.wins, l.callsFeitas);
  }

  // ---------------------------------------------------------------------
  // Comissão
  // ---------------------------------------------------------------------
  //
  // A conta é de `lib/comissao.ts`, e ela é feita VENDA POR VENDA — não sobre o
  // total da pessoa. Dois motivos: a regra depende de quem mais estava NAQUELA
  // venda (o sênior sozinho ganha 25%, acompanhado ganha o padrão do papel), e
  // discutir comissão no fim do mês exige mostrar a lista, não o total.
  //
  // Só entram as vendas da JANELA, e só as que têm card na operação filtrada:
  // é o mesmo recorte do dinheiro das linhas acima.
  const paraComissao: VendaParaComissao[] = vendas
    .filter((v) => v.dealId && porId.has(v.dealId) && dentro(v.paidAt, de, ate))
    .map((v, i) => ({
      saleId: v.saleId || `${v.dealId}:${v.paidAt}:${i}`,
      dealId: v.dealId as string,
      paidAt: v.paidAt as string,
      operacaoCents: typeof v.operacaoCents === "number" ? v.operacaoCents : v.netCents,
    }));
  const comissoes = comissoesProntas ?? calcularComissoes(state, paraComissao);
  /* Cada fatia cai na tabela do papel que a gerou. A fatia de SÊNIOR não tem
     papel na venda — ela existe participando ou não —, então ela segue a função
     da pessoa: o Caio aparece entre os closers, o Kaio entre os SDRs.
     A fatia do DONO não entra em nenhuma das duas: ele não é avaliado como
     closer nem como SDR, e a parte dele aparece na visão de Comissões. */
  const funcaoDaPessoa = new Map((state.members ?? []).map((m) => [m.id, funcaoDe(m)]));
  for (const r of comissoes.rateios) {
    for (const f of r.fatias) {
      if (f.papel === "Dono") continue;
      const onde = f.papel === "Sênior" ? funcaoDaPessoa.get(f.pessoaId) : f.papel;
      if (onde === "Closer") linhaCloser(f.pessoaId).comissaoCents += f.centavos;
      else if (onde === "SDR") linhaSdr(f.pessoaId).comissaoCents += f.centavos;
    }
  }

  // Ranking: quem converte mais primeiro; empate, quem fez mais call.
  const ordenar = <T extends { conversao: number; callsFeitas: number; nome: string }>(xs: T[]) =>
    xs.sort((a, b) => b.conversao - a.conversao || b.callsFeitas - a.callsFeitas || a.nome.localeCompare(b.nome));

  return {
    periodo,
    closers: ordenar([...closers.values()]),
    sdrs: ordenar([...sdrs.values()]),
    detalhe,
    naoReconhecidas: [...naoReconhecidas].slice(0, 20),
    comissoes,
  };
}
