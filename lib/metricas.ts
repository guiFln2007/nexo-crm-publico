// Métricas por SDR, por closer e da operação.
//
// Tudo aqui é função pura: entra o documento do CRM mais as vendas das
// plataformas, sai número. Sem banco, sem fetch — assim dá para testar cada
// definição, que é o que importa numa tela que vai ser usada para cobrar
// gente.
//
// REGRA DE CRÉDITO DA VENDA
// Venda da Cakto/TMB entra para o SDR e para o closer do lead a que ela está
// vinculada, desde que paga até 30 dias depois do fechamento. Passou disso,
// não é mais daquela call — é outra conversa, e creditar seria inflar número.
// Reembolso e chargeback estornam: saem do valor e, com isso, da comissão.
//
// O QUE CADA NÚMERO SIGNIFICA está no comentário de cada bloco. Se a definição
// não couber numa frase, a métrica está errada.
import { funcaoDe, naLixeira } from "./crm";
import { noShowDaCall } from "./no-show";
import { EH_DOWNSELL } from "./call-resultado";
import type { Deal, Divisao, Meeting, State } from "./crm";

export const JANELA_CREDITO_DIAS = 30;
/** Lead sem nenhum movimento por mais que isto está parado. */
export const PARADO_DIAS = 2;

export type VendaExterna = {
  dealId: string | null; platform: string; line: string;
  grossCents: number; paidAt: string | null;
  refundedAt: string | null; chargebackAt: string | null;
};

export type Filtro = { de: string; ate: string; operacao?: string };

/* "Sem leitura" saiu da conta em 25/11. Ela contava o lead que o SDR ainda
   não classificou, o que na prática era quase todo lead novo — e virava um
   selo empilhado embaixo do número de qualificados, desalinhando a linha. O
   que interessa é quantos estão quentes, aquecidos e frios. */
export type Temperaturas = { frio: number; aquecido: number; quente: number };
export type Motivo = { motivo: string; n: number };

export type MetricaSdr = {
  id: string; nome: string;
  conversas: number; qualificados: number; temperatura: Temperaturas;
  callsMarcadas: number; callsFeitas: number; noShow: number;
  /** No-show sobre as calls que ele marcou, em %. */
  taxaNoShow: number;
  devolvidas: number; motivosDevolucao: Motivo[];
  wins: number; valorGeradoCents: number;
  primeiraRespostaMin: number | null;
};

export type MetricaCloser = {
  id: string; nome: string;
  callsFeitas: number; wins: number; losses: number; emFup: number;
  /** Calls em que o lead não apareceu, e a taxa sobre as que ele recebeu. */
  noShow: number; taxaNoShow: number;
  motivosLoss: Motivo[];
  conversao: number; valorVendidoCents: number; ticketMedioCents: number;
  minutosAteWin: number | null;
  reembolsos: number; chargebacks: number; estornadoCents: number;
  fupsAtrasados: number;
  /** Mentoria e downsell separados: ticket e margem dos dois não se parecem. */
  winsMentoria: number; winsDownsell: number;
  valorMentoriaCents: number; valorDownsellCents: number; taxaDownsell: number;
};

export type Origem = { origem: string; leads: number; qualificados: number; wins: number; valorCents: number; conversao: number; importados: number };

export type Comissao = { id: string; nome: string; papel: "SDR" | "Closer"; baseCents: number; percent: number; valorCents: number };

export type Metricas = {
  periodo: Filtro;
  sdrs: MetricaSdr[];
  closers: MetricaCloser[];
  funil: { leads: number; qualificados: number; callsMarcadas: number; callsFeitas: number; wins: number };
  origens: Origem[];
  leadsParados: { id: string; contato: string; dono: string; stage: string; diasParado: number }[];
  comissoes: { configurada: boolean; linhas: Comissao[]; totalCents: number };
  totais: { leads: number; wins: number; vendasImportadas: number; valorCents: number; valorImportadoCents: number; estornadoCents: number };
};

const ms = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);
const dentro = (iso: string | null | undefined, de: number, ate: number) => {
  const t = ms(iso);
  return Number.isFinite(t) && t >= de && t <= ate;
};
const dias = (a: number, b: number) => (b - a) / 86_400_000;

/** Mediana, não média: uma resposta esquecida de 3 dias não pode mover o número da equipe. */
function mediana(valores: number[]): number | null {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : Math.round((v[meio - 1] + v[meio]) / 2);
}

function ranking(itens: string[]): Motivo[] {
  const conta = new Map<string, number>();
  for (const i of itens) {
    const m = (i || "").trim() || "Sem motivo registrado";
    conta.set(m, (conta.get(m) ?? 0) + 1);
  }
  return [...conta].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n);
}

/**
 * Lead que nasceu vendido: veio de uma compra na Cakto/TMB e entrou no CRM já
 * ganho, sem call e sem closer. Conta como dinheiro, nunca como conversão — ou
 * a taxa de fechamento da equipe vira ficção (no dia em que escrevi isto, 64
 * desses davam "96% de conversão" sem ninguém ter falado com ninguém).
 */
const nasceuVendido = (d: Deal) =>
  d.stage === "won" && !d.closerId && !!d.tags?.some((t) => t === "Cakto" || t === "TMB");

/** Lead que passou de "em conversa" já foi qualificado por alguém. */
const qualificado = (d: Deal) => d.stage !== "conversation";

/**
 * Quando o lead foi ganho.
 *
 * `wonAt` não é campo gravado no documento: a tela o calcula a partir da venda
 * ativa do lead (visibleState em lib/crm). Quem lê o estado cru — como aqui —
 * precisa fazer a mesma conta, senão todo fechamento feito na mão aparece como
 * "sem data" e some das métricas. Só o lead que nasce de compra importada já
 * traz a data pronta.
 */
function ganhoEm(d: Deal, vendas: Map<string, string>): string | undefined {
  return d.wonAt ?? vendas.get(d.id);
}

/**
 * Call que não aconteceu porque o lead não apareceu.
 *
 * Desde 08/12 isto é um FATO registrado: o botão No-show grava `deal.noShow` e
 * deixa a call com status `No-show`. A conta mora em `lib/no-show.ts`, junto do
 * registro, e ainda reconhece o que valia antes — reunião cancelada depois da
 * hora, lead perdido por não comparecer —, porque o histórico de novembro não
 * tem registro nenhum e estrear a coluna zerando o passado seria trocar um
 * dado ruim por nenhum dado.
 */
const foiNoShow = (m: Meeting, d: Deal | undefined, agora: number) => noShowDaCall(m, d, agora);

export function calcular(state: State, vendas: VendaExterna[], filtro: Filtro, agora = Date.now()): Metricas {
  const de = ms(filtro.de), ate = ms(filtro.ate);
  const naOperacao = <T extends { project?: string }>(x: T) => !filtro.operacao || x.project === filtro.operacao;

  // Lead na lixeira não conta para ninguém: nem na conversão, nem no ranking,
  // nem no que ficou parado. Quem lê o estado cru (este cálculo roda no
  // servidor) precisa filtrar na mão, porque `visibleState` não passou aqui.
  const deals = state.deals.filter((d) => !naLixeira(d)).filter(naOperacao);
  const porId = new Map(deals.map((d) => [d.id, d]));
  const contato = (d: Deal) => state.contacts.find((c) => c.id === d.contactId)?.name || "Sem nome";
  const nome = (id: string) => state.members.find((m) => m.id === id)?.name || "Sem responsável";

  // Reuniões e mensagens só dos leads que entraram no filtro.
  const meetings = state.meetings.filter((m) => porId.has(m.dealId));
  // Venda ativa de cada lead: é ela que diz quando o fechamento aconteceu.
  const vendaDoDeal = new Map<string, string>();
  for (const v of state.sales) {
    if (v.status === "Ativa" && v.dealId && v.createdAt) vendaDoDeal.set(v.dealId, v.createdAt);
  }
  const ganhou = (d: Deal) => d.stage === "won" && dentro(ganhoEm(d, vendaDoDeal), de, ate);
  const criadaEm = (m: Meeting) => m.createdAt || m.start;

  // ---------------------------------------------------------------------
  // Venda das plataformas creditada ao lead
  // ---------------------------------------------------------------------
  const creditoPorDeal = new Map<string, { bruto: number; estornado: number; reembolsos: number; chargebacks: number }>();
  for (const v of vendas) {
    if (!v.dealId) continue;
    const d = porId.get(v.dealId);
    if (!d || !v.paidAt) continue;
    const marco = ms(ganhoEm(d, vendaDoDeal) || d.updatedAt);
    // Fora da janela de 30 dias a venda existe, mas não é mérito daquela call.
    if (Number.isFinite(marco) && dias(marco, ms(v.paidAt)) > JANELA_CREDITO_DIAS) continue;
    if (!dentro(v.paidAt, de, ate)) continue;

    const atual = creditoPorDeal.get(v.dealId) ?? { bruto: 0, estornado: 0, reembolsos: 0, chargebacks: 0 };
    const devolvida = !!v.refundedAt || !!v.chargebackAt;
    if (devolvida) {
      atual.estornado += v.grossCents;
      if (v.refundedAt) atual.reembolsos += 1;
      if (v.chargebackAt) atual.chargebacks += 1;
    } else {
      atual.bruto += v.grossCents;
    }
    creditoPorDeal.set(v.dealId, atual);
  }
  const credito = (dealId: string) => creditoPorDeal.get(dealId) ?? { bruto: 0, estornado: 0, reembolsos: 0, chargebacks: 0 };

  /**
   * Valor de um lead ganho: a venda da plataforma manda, porque é dinheiro que
   * entrou de verdade. Só quando não existe venda vinculada é que vale o valor
   * digitado no lead — senão o mesmo fechamento contaria duas vezes.
   */
  const valorDoWin = (d: Deal) => {
    const c = credito(d.id);
    return c.bruto > 0 ? c.bruto : d.value || 0;
  };

  // ---------------------------------------------------------------------
  // Tempo até a primeira resposta
  // ---------------------------------------------------------------------
  const respostaPorDeal = new Map<string, number>();
  const porDealMsgs = new Map<string, typeof state.messages>();
  for (const m of state.messages) {
    if (!porId.has(m.dealId)) continue;
    const lista = porDealMsgs.get(m.dealId) ?? [];
    lista.push(m);
    porDealMsgs.set(m.dealId, lista);
  }
  for (const [dealId, lista] of porDealMsgs) {
    const ordenadas = [...lista].sort((a, b) => ms(a.at) - ms(b.at));
    const entrada = ordenadas.find((m) => m.direction === "in");
    if (!entrada || !dentro(entrada.at, de, ate)) continue;
    const resposta = ordenadas.find((m) => m.direction === "out" && ms(m.at) >= ms(entrada.at));
    if (!resposta) continue;
    respostaPorDeal.set(dealId, Math.round((ms(resposta.at) - ms(entrada.at)) / 60_000));
  }

  // ---------------------------------------------------------------------
  // SDR
  // ---------------------------------------------------------------------
  const devolucoes = (state.devolucoes || []).filter((x) => naOperacao(x) && dentro(x.at, de, ate));
  const exerce = (id: string, papel: "SDR" | "Closer") => {
    const m = state.members.find((x) => x.id === id);
    return !!m && funcaoDe(m) === papel;
  };
  const idsSdr = [...new Set([
    ...state.members.filter((m) => m.active && funcaoDe(m) === "SDR").map((m) => m.id),
    ...deals.filter((d) => d.sdrId && exerce(d.sdrId, "SDR")).map((d) => d.sdrId),
  ])];

  const sdrs: MetricaSdr[] = idsSdr.map((id) => {
    const meus = deals.filter((d) => d.sdrId === id);
    const novos = meus.filter((d) => dentro(d.createdAt, de, ate));
    const quali = novos.filter(qualificado);

    const temperatura: Temperaturas = { frio: 0, aquecido: 0, quente: 0 };
    for (const d of quali) {
      if (d.temperature === "frio") temperatura.frio++;
      else if (d.temperature === "aquecido") temperatura.aquecido++;
      else if (d.temperature === "quente") temperatura.quente++;
    }

    const minhasCalls = meetings.filter((m) => porId.get(m.dealId)?.sdrId === id);
    const marcadas = minhasCalls.filter((m) => dentro(criadaEm(m), de, ate));
    const feitas = minhasCalls.filter((m) => m.status === "Realizada" && dentro(m.start, de, ate));
    const noShow = minhasCalls.filter((m) => dentro(m.start, de, ate) && foiNoShow(m, porId.get(m.dealId), agora));

    const minhasDevolucoes = devolucoes.filter((x) => x.sdrId === id);
    const ganhos = meus.filter(ganhou);

    const tempos = meus.map((d) => respostaPorDeal.get(d.id)).filter((n): n is number => typeof n === "number");

    return {
      id, nome: nome(id),
      conversas: novos.length,
      qualificados: quali.length,
      temperatura,
      callsMarcadas: marcadas.length,
      callsFeitas: feitas.length,
      noShow: noShow.length,
      taxaNoShow: marcadas.length ? Math.round((noShow.length / marcadas.length) * 100) : 0,
      devolvidas: minhasDevolucoes.length,
      motivosDevolucao: ranking(minhasDevolucoes.map((x) => x.motivo)),
      wins: ganhos.length,
      valorGeradoCents: ganhos.reduce((n, d) => n + valorDoWin(d), 0),
      primeiraRespostaMin: mediana(tempos),
    };
  }).sort((a, b) => b.valorGeradoCents - a.valorGeradoCents);

  // ---------------------------------------------------------------------
  // Closer
  // ---------------------------------------------------------------------
  const idsCloser = [...new Set([
    ...state.members.filter((m) => m.active && funcaoDe(m) === "Closer").map((m) => m.id),
    ...deals.filter((d) => d.closerId && exerce(d.closerId, "Closer")).map((d) => d.closerId),
  ])];

  const closers: MetricaCloser[] = idsCloser.map((id) => {
    const meus = deals.filter((d) => d.closerId === id);
    const feitas = meetings.filter((m) => m.status === "Realizada" && dentro(m.start, de, ate) && porId.get(m.dealId)?.closerId === id);
    /* As calls DELE na janela, pela hora da call: é a agenda que ele recebeu
       para trabalhar, e é o denominador honesto da taxa de no-show. */
    const recebidas = meetings.filter((m) => dentro(m.start, de, ate) && (m.ownerId === id || porId.get(m.dealId)?.closerId === id));
    const faltaram = recebidas.filter((m) => foiNoShow(m, porId.get(m.dealId), agora));
    const ganhos = meus.filter(ganhou);
    const perdidos = meus.filter((d) => d.stage === "lost" && dentro(d.updatedAt, de, ate));
    const emFup = meus.filter((d) => d.stage === "followup");

    const valor = ganhos.reduce((n, d) => n + valorDoWin(d), 0);
    const downsell = ganhos.filter((d) => EH_DOWNSELL(d.product));
    const mentoria = ganhos.filter((d) => !EH_DOWNSELL(d.product));
    const valorDownsell = downsell.reduce((n, d) => n + valorDoWin(d), 0);
    const estorno = meus.reduce((n, d) => n + credito(d.id).estornado, 0);

    // Da última call realizada até o fechamento: é o tempo que ele leva para
    // transformar conversa em sim.
    const temposWin = ganhos.map((d) => {
      const calls = meetings.filter((m) => m.dealId === d.id && m.status === "Realizada").sort((a, b) => ms(b.start) - ms(a.start));
      const ultima = calls[0];
      const quando = ganhoEm(d, vendaDoDeal);
      if (!ultima || !quando) return null;
      const delta = ms(quando) - ms(ultima.start);
      return delta >= 0 ? Math.round(delta / 60_000) : null;
    }).filter((n): n is number => typeof n === "number");

    return {
      id, nome: nome(id),
      callsFeitas: feitas.length,
      wins: ganhos.length,
      losses: perdidos.length,
      emFup: emFup.length,
      noShow: faltaram.length,
      taxaNoShow: recebidas.length ? Math.round((faltaram.length / recebidas.length) * 100) : 0,
      motivosLoss: ranking(perdidos.map((d) => d.lossReason || "")),
      conversao: feitas.length ? Math.round((ganhos.length / feitas.length) * 100) : 0,
      valorVendidoCents: valor,
      ticketMedioCents: ganhos.length ? Math.round(valor / ganhos.length) : 0,
      winsMentoria: mentoria.length,
      winsDownsell: downsell.length,
      valorMentoriaCents: valor - valorDownsell,
      valorDownsellCents: valorDownsell,
      // Quanto do que ele fecha é downsell. Alto demais e a mentoria não está
      // sendo vendida; zero com muitos LOSS é dinheiro deixado na mesa.
      taxaDownsell: ganhos.length ? Math.round((downsell.length / ganhos.length) * 100) : 0,
      minutosAteWin: mediana(temposWin),
      reembolsos: meus.reduce((n, d) => n + credito(d.id).reembolsos, 0),
      chargebacks: meus.reduce((n, d) => n + credito(d.id).chargebacks, 0),
      estornadoCents: estorno,
      // FUP atrasado é promessa vencida: a data de retorno já passou.
      fupsAtrasados: emFup.filter((d) => d.followupAt && ms(d.followupAt) < agora).length,
    };
  }).sort((a, b) => b.valorVendidoCents - a.valorVendidoCents);

  // ---------------------------------------------------------------------
  // Funil e origem
  // ---------------------------------------------------------------------
  const noPeriodo = deals.filter((d) => dentro(d.createdAt, de, ate));
  const ganhosPeriodo = deals.filter(ganhou);

  const trabalhados = noPeriodo.filter((d) => !nasceuVendido(d));
  const funil = {
    leads: trabalhados.length,
    qualificados: trabalhados.filter(qualificado).length,
    callsMarcadas: meetings.filter((m) => dentro(criadaEm(m), de, ate)).length,
    callsFeitas: meetings.filter((m) => m.status === "Realizada" && dentro(m.start, de, ate)).length,
    wins: ganhosPeriodo.filter((d) => !nasceuVendido(d)).length,
  };

  /** De onde o lead veio. Quem nasceu de uma compra é "comprador low ticket". */
  const origemDe = (d: Deal) =>
    d.tags?.some((t) => t === "Cakto" || t === "TMB") ? "Comprador low ticket" : (d.source || "Não identificado");

  const origens: Origem[] = [...new Set(noPeriodo.map(origemDe))].map((origem) => {
    const leads = noPeriodo.filter((d) => origemDe(d) === origem);
    const wins = leads.filter((d) => d.stage === "won");
    // Conversão é sobre quem foi trabalhado: quem já chegou comprado não entra
    // no denominador nem no numerador.
    const base = leads.filter((d) => !nasceuVendido(d));
    const fechados = base.filter((d) => d.stage === "won");
    return {
      origem,
      leads: leads.length,
      qualificados: leads.filter(qualificado).length,
      wins: wins.length,
      valorCents: wins.reduce((n, d) => n + valorDoWin(d), 0),
      conversao: base.length ? Math.round((fechados.length / base.length) * 100) : 0,
      importados: leads.length - base.length,
    };
  }).sort((a, b) => b.leads - a.leads);

  const leadsParados = deals
    .filter((d) => !["won", "lost"].includes(d.stage) && dias(ms(d.updatedAt), agora) > PARADO_DIAS)
    .map((d) => ({
      id: d.id, contato: contato(d), dono: nome(d.ownerId), stage: d.stage,
      diasParado: Math.floor(dias(ms(d.updatedAt), agora)),
    }))
    .sort((a, b) => b.diasParado - a.diasParado);

  // ---------------------------------------------------------------------
  // Comissão
  // ---------------------------------------------------------------------
  const divisao: Divisao | undefined = state.divisao;
  const configurada = !!divisao && (divisao.sdrPercent !== null || divisao.closerPercent !== null);
  const linhas: Comissao[] = [];
  if (configurada && divisao) {
    // A base é o valor líquido do estorno: comissão sobre venda devolvida não
    // existe, e pagar para depois cobrar de volta é pior do que não pagar.
    if (divisao.sdrPercent !== null) {
      for (const s of sdrs) {
        const base = Math.max(0, s.valorGeradoCents);
        if (base) linhas.push({ id: s.id, nome: s.nome, papel: "SDR", baseCents: base, percent: divisao.sdrPercent, valorCents: Math.round(base * divisao.sdrPercent / 100) });
      }
    }
    if (divisao.closerPercent !== null) {
      for (const c of closers) {
        const base = Math.max(0, c.valorVendidoCents - c.estornadoCents);
        if (base) linhas.push({ id: c.id, nome: c.nome, papel: "Closer", baseCents: base, percent: divisao.closerPercent, valorCents: Math.round(base * divisao.closerPercent / 100) });
      }
    }
  }

  return {
    periodo: filtro,
    sdrs, closers, funil, origens, leadsParados,
    comissoes: { configurada, linhas, totalCents: linhas.reduce((n, l) => n + l.valorCents, 0) },
    totais: {
      leads: trabalhados.length,
      vendasImportadas: ganhosPeriodo.filter(nasceuVendido).length,
      wins: ganhosPeriodo.filter((d) => !nasceuVendido(d)).length,
      // Dinheiro também vem separado: o que a equipe fechou e o que entrou
      // sozinho pela plataforma são conversas diferentes.
      valorCents: ganhosPeriodo.filter((d) => !nasceuVendido(d)).reduce((n, d) => n + valorDoWin(d), 0),
      valorImportadoCents: ganhosPeriodo.filter(nasceuVendido).reduce((n, d) => n + valorDoWin(d), 0),
      estornadoCents: closers.reduce((n, c) => n + c.estornadoCents, 0),
    },
  };
}
