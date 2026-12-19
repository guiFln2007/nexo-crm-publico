// Como cada venda de mentoria é repartida.
//
// A conta mora aqui, pura, porque comissão é a conversa mais caprichosa do mês:
// discutir número com alguém que trabalhou exige mostrar venda por venda de
// onde ele saiu, e não um total que ninguém sabe refazer.
//
// ## A base
//
// **O CAIXA DA OPERAÇÃO: `net_cents + partner_cents`.** É o mesmo número do
// card de caixa do dashboard (`daOperacao`, em `app/api/dashboard/route.ts`), e
// é o bolo que a operação reparte. Fora dele ficam, de propósito:
//
//   - a taxa da plataforma (`fee_cents`), que nunca entrou;
//   - o ágio do parcelamento da TMB e o juro do parcelamento da Cakto, que a
//     plataforma retém.
//
// Não é `net_cents` sozinho, que é a fatia do dono DEPOIS da divisão com os
// coprodutores; nem `gross_cents`, que é quase o dobro numa venda dividida.
//
// ## A regra, de 28/11/2026
//
// O caixa de cada venda é repartido assim, e a soma FECHA EM 100%:
//
//   1. o **dono** leva 50%, sempre, de toda venda;
//   2. os outros 50% são da equipe. Deles sai primeiro o papel de quem é
//      COMUM: SDR 5% e closer 10%, só de quem participou da venda;
//   3. **o que sobrar dos 50% é dividido IGUALMENTE entre os sêniores**, hoje
//      Closer Sênior e SDR Sênior — participando da venda ou não.
//
// Sênior não recebe pelo papel. Quando o Caio fecha uma venda ele não ganha os
// 10% de closer: ele ganha a parte de sênior, que é maior justamente porque o
// papel não foi pago a ninguém.
//
//   | venda                              | SDR | closer | cada sênior |
//   |------------------------------------|-----|--------|-------------|
//   | SDR comum + closer comum           |  5% |    10% |       17,5% |
//   | só closer comum (ou SDR é sênior)  |   — |    10% |         20% |
//   | SDR comum + closer é o Caio        |  5% |      — |       22,5% |
//   | só os sêniores                     |   — |      — |         25% |
//   | a mesma pessoa comum nos 2 papéis  |  5% |    10% |       17,5% |
//
// ## O centavo
//
// A soma tem de dar o caixa EXATO. Percentual em cima de centavo não fecha
// sozinho — 5% de R$ 4.304,28 é R$ 215,214 —, então as fatias de percentual
// são arredondadas e **os sêniores ficam com o que restar**, dividido em partes
// iguais com o centavo que sobra indo para o primeiro da ordem alfabética. O
// percentual que a tela mostra para o sênior é o nominal; o valor é o exato.
//
// ## O que nunca acontece calado
//
// Venda que não fecha em 100% — nenhum sênior cadastrado, ou percentuais que
// somam mais que a parte da equipe — sai com `aviso` preenchido e `fechaCem`
// falso, e a tela mostra. É o mesmo princípio do resto do CRM: o que o sistema
// não soube repartir aparece em vez de sumir.
import { funcaoDe } from "./crm";
import type { Member, State } from "./crm";

/** O combinado da operação. Mora em `state.divisao`. */
export type ConfigComissao = {
  /** Quanto o dono leva de toda venda. */
  donoPercent: number;
  /** O que um SDR COMUM leva quando o lead da venda é dele. */
  sdrPercent: number;
  /** O que um closer COMUM leva quando foi ele quem fechou. */
  closerPercent: number;
};

export const PADRAO: ConfigComissao = { donoPercent: 50, sdrPercent: 5, closerPercent: 10 };

export type PapelNaVenda = "Dono" | "SDR" | "Closer" | "Sênior";

/** Uma venda, já com a base pronta. `operacaoCents` é net + partner. */
export type VendaParaComissao = {
  saleId: string;
  dealId: string;
  paidAt: string;
  operacaoCents: number;
  produto?: string;
  plataforma?: string;
};

/** O pedaço de uma pessoa numa venda. */
export type Fatia = {
  pessoaId: string;
  nome: string;
  papel: PapelNaVenda;
  /** O percentual nominal, para a tela. O valor que vale é `centavos`. */
  percent: number;
  centavos: number;
};

/** Uma venda repartida. */
export type Rateio = {
  saleId: string;
  dealId: string;
  lead: string;
  paidAt: string;
  caixaCents: number;
  fatias: Fatia[];
  /** A soma das fatias é exatamente o caixa. */
  fechaCem: boolean;
  /** Por que não fechou, ou o que foi decidido fora do comum. */
  aviso?: string;
  produto?: string;
  plataforma?: string;
};

export type TotalDaPessoa = {
  pessoaId: string;
  nome: string;
  funcao: string;
  senior: boolean;
  dono: boolean;
  vendas: number;
  comissaoCents: number;
};

export type Comissoes = {
  config: ConfigComissao;
  seniores: { id: string; nome: string }[];
  rateios: Rateio[];
  porPessoa: TotalDaPessoa[];
  avisos: Rateio[];
  totalCaixaCents: number;
  totalDistribuidoCents: number;
};

/** O combinado que está valendo, com o padrão onde o dono não definiu. */
export function configDe(state: State): ConfigComissao {
  const d = state.divisao;
  const n = (v: unknown, padrao: number) => (typeof v === "number" && Number.isFinite(v) ? v : padrao);
  return {
    donoPercent: n(d?.donoPercent, PADRAO.donoPercent),
    sdrPercent: n(d?.sdrPercent, PADRAO.sdrPercent),
    closerPercent: n(d?.closerPercent, PADRAO.closerPercent),
  };
}

/** Os sêniores da operação, em ordem alfabética — a ordem decide o centavo. */
export function senioresDe(state: State): Member[] {
  return (state.members ?? [])
    .filter((m) => m.senior && m.active)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

const aplicar = (baseCents: number, percent: number) => Math.round((baseCents * percent) / 100);

/** O que a regra precisa saber da operação para repartir qualquer venda. */
export type BaseDaDivisao = {
  config: ConfigComissao;
  seniores: Member[];
  membroPor: Map<string, Member>;
  donoId: string;
  nomeDoDono: string;
};

/** Lê do documento, uma vez, o que `repartirVenda` vai usar em cada venda. */
export function prepararDivisao(state: State): BaseDaDivisao {
  const membroPor = new Map((state.members ?? []).map((m) => [m.id, m]));
  return {
    config: configDe(state),
    seniores: senioresDe(state),
    membroPor,
    donoId: state.ownerId,
    nomeDoDono: membroPor.get(state.ownerId)?.name || "Proprietário",
  };
}

/**
 * UMA venda repartida. É a regra inteira, e o único lugar onde ela mora.
 *
 * Foi extraída daqui de baixo em 01/12, quando o aviso de venda no celular
 * passou a dizer a comissão de cada um: o aviso e a tela de Desempenho têm de
 * dar o MESMO número, e a única forma de garantir isso é não existir uma
 * segunda conta. Quem tem o card passa `sdrId` e `closerId` dele; quem não tem
 * card — venda que entrou pela plataforma sem lead no pipeline — passa vazio, e
 * a repartição segue: o dono leva a parte dele e os sêniores dividem o resto,
 * que é exatamente o que a regra manda quando ninguém da equipe participou.
 */
export function repartirVenda(
  base: BaseDaDivisao,
  caixaCents: number,
  papeis: { sdrId?: string; closerId?: string },
): { fatias: Fatia[]; avisos: string[] } {
  const { config, seniores, membroPor, donoId, nomeDoDono } = base;
  const equipePercent = 100 - config.donoPercent;
  const fatias: Fatia[] = [];
  const avisos: string[] = [];

  // 1. O dono, sempre.
  fatias.push({
    pessoaId: donoId, nome: nomeDoDono,
    papel: "Dono", percent: config.donoPercent, centavos: aplicar(caixaCents, config.donoPercent),
  });

  /* 2. O papel de quem é COMUM. Comum = está na equipe, não é sênior e não é
     o dono. Sênior não recebe pelo papel (a parte dele é a sobra); e o dono
     também não, porque ele já levou a dele antes de tudo — pagar os 10% a ele
     seria tirar da equipe para dar a quem já recebeu. */
  const comum = (id: string | undefined) => {
    if (!id) return undefined;
    const m = membroPor.get(id);
    if (!m) { avisos.push("alguém do card não está mais na equipe"); return undefined; }
    if (m.id === donoId) { avisos.push(`${m.name} é o dono e não recebe também pelo papel`); return undefined; }
    if (m.senior) return undefined;
    return m;
  };

  const sdr = comum(papeis.sdrId);
  const closer = comum(papeis.closerId);
  if (sdr) fatias.push({ pessoaId: sdr.id, nome: sdr.name, papel: "SDR", percent: config.sdrPercent, centavos: aplicar(caixaCents, config.sdrPercent) });
  if (closer) fatias.push({ pessoaId: closer.id, nome: closer.name, papel: "Closer", percent: config.closerPercent, centavos: aplicar(caixaCents, config.closerPercent) });

  /* 3. A sobra, dividida igualmente entre os sêniores — participando da venda
     ou não. Ela é o RESTO EM CENTAVOS, e não um percentual aplicado de novo:
     é assim que a soma fecha o caixa exato, sem sobrar nem faltar um centavo
     de arredondamento. */
  const pagoAteAqui = fatias.reduce((n, f) => n + f.centavos, 0);
  const sobra = caixaCents - pagoAteAqui;
  const percentNominal = equipePercent - (sdr ? config.sdrPercent : 0) - (closer ? config.closerPercent : 0);

  if (!seniores.length) {
    avisos.push("nenhum sênior cadastrado: a sobra da equipe ficou sem dono");
  } else if (sobra < 0) {
    avisos.push("os percentuais somam mais do que o caixa: a sobra ficou negativa e não foi distribuída");
  } else {
    const porCabeca = Math.floor(sobra / seniores.length);
    const resto = sobra - porCabeca * seniores.length;
    seniores.forEach((sr, i) => {
      fatias.push({
        pessoaId: sr.id, nome: sr.name, papel: "Sênior",
        percent: Math.round((percentNominal / seniores.length) * 100) / 100,
        // O centavo que sobra da divisão vai para o primeiro da ordem.
        centavos: porCabeca + (i < resto ? 1 : 0),
      });
    });
  }

  return { fatias, avisos };
}

/**
 * Reparte as vendas do período.
 *
 * `vendas` são as aprovadas, pagas na janela, amarradas a um card e não
 * arquivadas — o recorte é de quem chama, porque ele mora no SQL.
 */
export function calcularComissoes(state: State, vendas: VendaParaComissao[]): Comissoes {
  const divisao = prepararDivisao(state);
  const { config, seniores, membroPor, donoId } = divisao;
  const cards = new Map((state.deals ?? []).map((d) => [d.id, d]));
  const nomeDoLead = (contactId: string | undefined) =>
    (state.contacts ?? []).find((c) => c.id === contactId)?.name || "Sem nome";

  const rateios: Rateio[] = [];

  for (const v of vendas) {
    const card = cards.get(v.dealId);
    const caixa = v.operacaoCents;
    const base = {
      saleId: v.saleId, dealId: v.dealId, paidAt: v.paidAt, caixaCents: caixa,
      lead: card ? nomeDoLead(card.contactId) : "Card fora da operação filtrada",
      produto: v.produto, plataforma: v.plataforma,
    };

    if (!card) {
      rateios.push({ ...base, fatias: [], fechaCem: false, aviso: "o card desta venda não está na operação filtrada" });
      continue;
    }

    const { fatias, avisos } = repartirVenda(divisao, caixa, { sdrId: card.sdrId, closerId: card.closerId });
    const soma = fatias.reduce((n, f) => n + f.centavos, 0);
    rateios.push({
      ...base, fatias, fechaCem: soma === caixa,
      aviso: avisos.length ? avisos.join("; ") : undefined,
    });
  }

  // Total por pessoa. Uma venda conta uma vez, mesmo com duas fatias.
  const porPessoa = new Map<string, TotalDaPessoa & { quais: Set<string> }>();
  for (const r of rateios) {
    for (const f of r.fatias) {
      const m = membroPor.get(f.pessoaId);
      const atual = porPessoa.get(f.pessoaId) ?? {
        pessoaId: f.pessoaId, nome: f.nome, funcao: m ? funcaoDe(m) : "",
        senior: !!m?.senior, dono: f.pessoaId === donoId,
        vendas: 0, comissaoCents: 0, quais: new Set<string>(),
      };
      atual.comissaoCents += f.centavos;
      atual.quais.add(r.saleId);
      atual.vendas = atual.quais.size;
      porPessoa.set(f.pessoaId, atual);
    }
  }

  return {
    config,
    seniores: seniores.map((s) => ({ id: s.id, nome: s.name })),
    rateios: rateios.sort((a, b) => (a.paidAt < b.paidAt ? 1 : a.paidAt > b.paidAt ? -1 : a.lead.localeCompare(b.lead, "pt-BR"))),
    porPessoa: [...porPessoa.values()]
      /* `quais` é só o contador de vendas distintas; ele não sai na resposta. */
      .map((x) => ({
        pessoaId: x.pessoaId, nome: x.nome, funcao: x.funcao, senior: x.senior,
        dono: x.dono, vendas: x.vendas, comissaoCents: x.comissaoCents,
      }))
      .sort((a, b) => b.comissaoCents - a.comissaoCents || a.nome.localeCompare(b.nome, "pt-BR")),
    avisos: rateios.filter((r) => !r.fechaCem || r.aviso),
    totalCaixaCents: rateios.reduce((n, r) => n + r.caixaCents, 0),
    totalDistribuidoCents: rateios.reduce((n, r) => n + r.fatias.reduce((x, f) => x + f.centavos, 0), 0),
  };
}
