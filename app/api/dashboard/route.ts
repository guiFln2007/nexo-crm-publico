// Os números da Visão geral.
//
// **O dinheiro vem da tabela de vendas, nunca dos cards do pipeline.** Essa é
// a razão de esta rota existir: o dashboard somava `state.sales`, que só
// existe para card de lead, e em 20/11 os 116 cards que a importação tinha
// criado sozinha foram para a lixeira — a receita do mês virou R$ 0,00 na
// tela enquanto a empresa tinha faturado oitenta e oito mil. Card de pipeline
// é trabalho da equipe; venda é o que a plataforma registrou. São coisas
// diferentes, e faturamento é a segunda.
//
// `escopo` troca a fonte sem trocar a tela: `operacao` é a empresa inteira,
// `pessoa` é só quem está logado — e o `memberId` de outra pessoa é ignorado
// para quem não é dono, como em todo o resto do CRM.
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { db } from "@/lib/d1";
import { funcaoDe, naLixeira, percentDaPessoa, percentDoSocio } from "@/lib/crm";
import type { Deal, Member, State } from "@/lib/crm";
import { depoisDoReset } from "@/lib/reset";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const DIA = 86_400_000;
const soData = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? (v as string) : null);
const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
/** Meia-noite de Brasília do dia, em UTC — que é como o banco guarda. */
const inicio = (dia: string) => `${dia}T03:00:00.000Z`;
const depois = (dia: string) => inicio(new Date(Date.parse(`${dia}T12:00:00Z`) + DIA).toISOString().slice(0, 10));
const somaDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);

/** Nome que a operação tem na tela, a partir da linha da venda. */
const OPERACAO: Record<string, string> = {
  MENTORIA: "Mentoria AdsBorba", LTA: "LTA", LTG: "Low Ticket Global",
  RATO_ADS: "RatoAds", ADS_BORBA: "AdsBorba", PERSONA_ADS_BORBA: "AdsBorba",
};

type Venda = { net_cents: number; gross_cents: number; fee_cents: number; partner_cents: number; line: string; platform: string; deal_id: string | null; paid_at: string; parcelas: number; pago_cents: number };
/** Uma parcela que foi paga dentro do período — inclusive de venda antiga. */
type ParcelaPaga = { amount_cents: number; gross_cents: number; fee_cents: number; net_cents: number; partner_cents: number; deal_id: string | null; line: string; platform: string; estimated: number };

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  let c;
  try { c = await context(request); }
  catch { return json({ error: "Sessão inválida." }, 401); }

  const url = new URL(request.url);
  const hoje = hojeBr();
  const de = soData(url.searchParams.get("de")) ?? `${hoje.slice(0, 7)}-01`;
  const ate = soData(url.searchParams.get("ate")) ?? hoje;
  if (de > ate) return json({ error: "A data inicial é depois da final." }, 400);

  const escopo = url.searchParams.get("escopo") === "pessoa" ? "pessoa" : "operacao";
  const pedido = url.searchParams.get("memberId");
  const alvoId = c.actor.isOwner && pedido ? pedido : c.actor.id;
  const membro: Member | undefined = c.state.members.find((m) => m.id === alvoId && m.active);

  const { results } = await db().prepare(
    /* `archived_at IS NULL`: venda de low ticket sem lead no pipeline foi
       arquivada em 20/11 e não soma mais aqui. É o CRM da mentoria. */
    `SELECT s.net_cents, s.gross_cents, s.fee_cents, s.partner_cents, s.line, s.platform, s.deal_id, s.paid_at,
            (SELECT COUNT(*) FROM installments i WHERE i.sale_id = s.id) AS parcelas,
            (SELECT COALESCE(SUM(i.amount_cents), 0) FROM installments i
              WHERE i.sale_id = s.id AND i.status = 'paga') AS pago_cents
       FROM sales s
      WHERE s.status = 'aprovada' AND s.archived_at IS NULL
        AND s.paid_at IS NOT NULL AND s.paid_at >= ? AND s.paid_at < ?`,
  ).bind(inicio(de), depois(ate)).all<Venda>();

  /* O que CAIU no período, que é outra pergunta.
     Uma venda parcelada entra inteira na receita no dia em que é aprovada,
     mas o dinheiro pinga ao longo de um ano — e o card de caixa somava a
     venda toda como se tivesse entrado. Aqui vale a PARCELA paga dentro da
     janela, venha ela de uma venda deste mês ou de março passado. */
  const { results: parcelas } = await db().prepare(
    `SELECT i.amount_cents, i.estimated, s.gross_cents, s.fee_cents, s.net_cents, s.partner_cents, s.deal_id, s.line, s.platform
       FROM installments i JOIN sales s ON s.id = i.sale_id
      WHERE i.status = 'paga' AND i.paid_at IS NOT NULL AND i.paid_at >= ? AND i.paid_at < ?
        AND s.status = 'aprovada' AND s.archived_at IS NULL`,
  ).bind(inicio(de), depois(ate)).all<ParcelaPaga>();

  // --- recorte da pessoa ---------------------------------------------------
  /* O CORTE DAS MÉTRICAS VALE AQUI TAMBÉM.
     O funil, a contagem de leads e as calls da Visão geral liam `c.state` cru:
     `visibleState` já tira o que o reset arquivou, mas NÃO corta por data, e
     por isso esta tela mostrava lead de antes do início da operação enquanto
     Métricas e Desempenho mostravam zero. Dois números diferentes para a mesma
     pergunta, na mesma sessão.
     O DINHEIRO não passa por aqui: receita, líquido e o que entrou saem de
     `sales` e seguem inteiros, porque reset de métrica não apaga pagamento. */
  const contagem = depoisDoReset(c.state);
  const vivos = contagem.deals.filter((d) => !naLixeira(d));
  const funcao = membro ? funcaoDe(membro) : "";
  const meusDeals: Deal[] = !membro ? []
    : funcao === "Closer" ? vivos.filter((d) => d.closerId === membro.id)
      : vivos.filter((d) => d.sdrId === membro.id || (!d.sdrId && d.ownerId === membro.id));
  const meusIds = new Set(meusDeals.map((d) => d.id));

  /* Sem função de SDR nem de closer não existe desempenho individual por lead.
     Mas quem é SÓCIO tem, sim, um número próprio: a fatia dele do resultado
     da operação. Antes a tela abria vazia com "escolha uma pessoa" para o
     dono, que é justamente quem mais olha esse número. */
  const fatiaDeSocio = escopo === "pessoa" && !funcao ? percentDoSocio(membro, c.state.divisao) : null;
  const semFuncao = escopo === "pessoa" && !funcao && fatiaDeSocio === null;

  const vendas = escopo === "pessoa"
    ? (fatiaDeSocio !== null ? results : (semFuncao ? [] : results.filter((v) => v.deal_id && meusIds.has(v.deal_id))))
    : results;
  /* A fatia multiplica SÓ dinheiro. Contagem de venda, de lead e de call
     continua sendo a da operação: metade de uma venda não existe. */
  const fatia = (cents: number) => fatiaDeSocio === null ? cents : Math.round((cents * fatiaDeSocio) / 100);

  /* FATURAMENTO da operação = o que ela vendeu, sem o juro do parcelamento.

     `gross_cents` guarda o que o CLIENTE pagou, e na Cakto isso inclui o juro
     de parcelar — R$ 900,39 numa oferta de R$ 6.000, por exemplo —, que a
     plataforma fica e a casa nunca vê. Conferido na API deles: `baseAmount`
     6.000 contra `amount` 6.900,39. É o mesmo caso do ágio da TMB, que a API
     dela sequer manda, e por isso a TMB já entrava certa aqui enquanto a
     Cakto entrava inflada.

     `net + partner` é o que sobra para as pessoas da operação depois da taxa,
     e funciona nas três plataformas: na TMB o parceiro é zero e dá o ticket
     menos 5%; na venda na mão dá o valor cheio; na Cakto dá a oferta menos a
     taxa, sem o juro. Somando a taxa de volta chega-se ao faturamento. */
  const daOperacao = (v: Venda) => (Number(v.net_cents) || 0) + (Number(v.partner_cents) || 0);
  const bruto = (v: Venda) => daOperacao(v) + (Number(v.fee_cents) || 0);
  /* LÍQUIDO DA OPERAÇÃO = bruto menos a taxa da plataforma. Só isso.
     `net_cents` guarda a fatia DELE depois da divisão — usá-lo aqui fazia o
     painel da operação descontar a parte do Caio, do Kaio e dos coprodutores,
     como se fosse custo. Não é: o dinheiro entrou na operação e depois foi
     repartido. Quanto cabe a cada um é a aba "Meu desempenho", que multiplica
     este número pela fatia da pessoa. */
  const liquido = (v: Venda) => daOperacao(v);
  const receitaCents = vendas.reduce((n, v) => n + bruto(v), 0);
  const liquidoCents = vendas.reduce((n, v) => n + liquido(v), 0);

  /* Caixa do período: parcela paga + venda sem cronograma.
     A parcela é gravada no valor do TICKET; o que entra na conta é ela menos
     a taxa da plataforma, na mesma proporção da venda. Venda sem parcela
     cadastrada (a Cakto não manda cronograma) conta como recebida no dia. */
  const minhasParcelas = escopo === "pessoa"
    ? (fatiaDeSocio !== null ? parcelas : (semFuncao ? [] : parcelas.filter((x) => x.deal_id && meusIds.has(x.deal_id))))
    : parcelas;
  /* A parcela foi gravada na proporção do que o cliente paga; o que chega na
     operação é a mesma fração do líquido dela. */
  const liquidoDaParcela = (x: ParcelaPaga) => {
    const b = Number(x.gross_cents) || 0;
    const l = (Number(x.net_cents) || 0) + (Number(x.partner_cents) || 0);
    return Math.round((Number(x.amount_cents) || 0) * (b > 0 ? l / b : 1));
  };
  const entrouCents = minhasParcelas.reduce((n, x) => n + liquidoDaParcela(x), 0)
    + vendas.filter((v) => !Number(v.parcelas)).reduce((n, v) => n + liquido(v), 0);
  /* Quanto desse caixa é INFERÊNCIA. A TMB só confirma boleto pago pelo
     webhook financeiro; sem ele, o CRM dá a parcela por paga quando ela
     venceu e o pedido está adimplente. O painel precisa dizer isso, senão o
     número parece extrato. */
  const estimadoCents = minhasParcelas.filter((x) => Number(x.estimated)).reduce((n, x) => n + liquidoDaParcela(x), 0);

  /* E o que ficou para depois, DESSAS vendas: o líquido delas menos o que
     delas já foi pago, em qualquer data. Parcela de venda de outro mês não
     entra aqui — ela já foi contada no mês em que a venda aconteceu. */
  const aReceberCents = vendas.reduce((n, v) => {
    if (!Number(v.parcelas)) return n;
    const b = bruto(v), l = liquido(v);
    const pago = Math.round((Number(v.pago_cents) || 0) * (b > 0 ? l / b : 1));
    return n + Math.max(0, l - pago);
  }, 0);


  /* Por PLATAFORMA, que é o corte que some quando tudo é "Mentoria
     AdsBorba": TMB e Cakto são a mesma linha de produto, então o donut por
     operação desenhava uma fatia só e dava a impressão de que a Cakto nem
     estava sendo puxada. */
  const NOME_PLATAFORMA: Record<string, string> = { tmb: "TMB", cakto: "Cakto", manual: "Na mão", zuptos: "Zuptos" };
  const porPlataforma = new Map<string, { name: string; entrou: number; liquido: number; vendas: number }>();
  const naPlataforma = (chave: string) => {
    const nome = NOME_PLATAFORMA[chave] ?? chave;
    const atual = porPlataforma.get(nome) ?? { name: nome, entrou: 0, liquido: 0, vendas: 0 };
    porPlataforma.set(nome, atual);
    return atual;
  };
  /* As LINHAS saem de `results` (a operação inteira), os VALORES de `vendas`
     (o escopo escolhido). Assim "Meu desempenho" tem as mesmas plataformas
     que "Operação", com zero onde a pessoa não vendeu — a tabela da legenda
     não muda de altura na troca, e a tela para de dar aquele tranco em que os
     painéis de baixo sobem e descem. */
  for (const v of results) naPlataforma(String(v.platform));
  for (const v of vendas) {
    const linha = naPlataforma(String(v.platform));
    linha.liquido += liquido(v);
    linha.vendas += 1;
    if (!Number(v.parcelas)) linha.entrou += liquido(v);
  }
  for (const x of minhasParcelas) naPlataforma(String(x.platform)).entrou += liquidoDaParcela(x);

  // Receita e caixa por operação, para os dois painéis do meio.
  const porProjeto = new Map<string, { name: string; revenue: number; net: number }>();
  // Mesma regra do donut de cima: as linhas são as da operação, sempre.
  for (const v of results) {
    const nome = OPERACAO[v.line] ?? "Outras";
    if (!porProjeto.has(nome)) porProjeto.set(nome, { name: nome, revenue: 0, net: 0 });
  }
  for (const v of vendas) {
    const nome = OPERACAO[v.line] ?? "Outras";
    const linha = porProjeto.get(nome) ?? { name: nome, revenue: 0, net: 0 };
    linha.revenue += bruto(v); linha.net += liquido(v);
    porProjeto.set(nome, linha);
  }

  // Série do gráfico: um ponto por dia até 90 dias, depois por mês.
  const dias = Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA) + 1;
  const serie: { label: string; vendasCents: number; recebidoCents: number }[] = [];
  if (dias > 0 && dias <= 90) {
    for (let i = 0; i < dias; i++) {
      const dia = somaDias(de, i);
      const doDia = vendas.filter((v) => v.paid_at >= inicio(dia) && v.paid_at < depois(dia));
      serie.push({ label: `${dia.slice(8)}/${dia.slice(5, 7)}`, vendasCents: doDia.reduce((n, v) => n + bruto(v), 0), recebidoCents: doDia.reduce((n, v) => n + liquido(v), 0) });
    }
  } else if (dias > 0) {
    const meses = new Map<string, { vendasCents: number; recebidoCents: number }>();
    for (const v of vendas) {
      // `paid_at` é UTC; o mês é o de Brasília.
      const mes = new Date(Date.parse(v.paid_at) - 3 * 3_600_000).toISOString().slice(0, 7);
      const linha = meses.get(mes) ?? { vendasCents: 0, recebidoCents: 0 };
      linha.vendasCents += bruto(v); linha.recebidoCents += liquido(v);
      meses.set(mes, linha);
    }
    for (const [mes, v] of [...meses.entries()].sort()) serie.push({ label: `${mes.slice(5)}/${mes.slice(2, 4)}`, ...v });
  }

  // --- funil e leads -------------------------------------------------------
  const base = escopo === "pessoa" ? (semFuncao ? [] : meusDeals) : vivos;
  const naJanela = (iso?: string | null) => !!iso && iso >= inicio(de) && iso < depois(ate);
  const etapa = (s: Deal["stage"]) => base.filter((d) => d.stage === s).length;
  const reunioes = (escopo === "pessoa"
    ? contagem.meetings.filter((m) => meusIds.has(m.dealId) || (funcao === "Closer" && m.ownerId === membro?.id))
    : contagem.meetings).filter((m) => naJanela(m.start));

  const percent = escopo === "pessoa" ? percentDaPessoa(membro, c.state.divisao) : null;
  /* O dinheiro sai já na fatia de quem está olhando; o resto (quantidade de
     venda, funil, calls) continua sendo o da operação inteira. */
  const comFatia = {
    receitaCents: fatia(receitaCents), liquidoCents: fatia(liquidoCents),
    entrouCents: fatia(entrouCents), aReceberCents: fatia(aReceberCents), estimadoCents: fatia(estimadoCents),
  };

  return json({
    escopo, de, ate, souDono: c.actor.isOwner, semFuncao,
    pessoa: membro ? { id: membro.id, nome: membro.name, funcao } : null,
    financeiro: {
      ...comFatia,
      fatiaDeSocio,
      /* Três peças que fecham o bruto: a taxa da plataforma, o que vai para
         OUTRAS PESSOAS e o que é seu.

         Somar taxa + sócios virava uma "taxa de plataforma" de quatorze mil
         que não existe — a metade da Cakto é do Caio e do Kaio. E usar
         `partner_cents` também não fechava: nas vendas da Cakto sobrava
         dinheiro que não é taxa, não é dos sócios cadastrados e não é dele
         (coprodutor da própria oferta). Por isso a coprodução é o RESTO:
         bruto menos taxa menos o líquido. Assim as três partes sempre somam o
         bruto, seja qual for o arranjo da oferta. */
      taxasCents: fatia(vendas.reduce((n, v) => n + (Number(v.fee_cents) || 0), 0)),
      parcelasPagas: minhasParcelas.length, vendas: vendas.length,
      /* Ordem ALFABÉTICA, e não por valor: ordenar por valor fazia as linhas
         trocarem de lugar ao alternar Operação e Meu desempenho (em Meu
         desempenho os valores da pessoa são outros, ou zero), e linha que
         muda de lugar é tranco na tela — foi o último resíduo de CLS da
         Visão geral. A ordem fixa também deixa comparar os dois modos lado a
         lado, que é para isso que a chave existe. */
      porPlataforma: [...porPlataforma.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      // O ticket médio segue o número que a tela mostra: o faturamento depois
      // das taxas, e não o de antes — senão os dois cartões não conversam.
      ticketCents: vendas.length ? Math.round(fatia(liquidoCents) / vendas.length) : 0,
      porProjeto: [...porProjeto.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      serie,
    },
    funil: {
      leads: base.filter((d) => naJanela(d.createdAt)).length,
      conversa: etapa("conversation"), marcando: etapa("booking"), agendada: etapa("scheduled"),
      feita: etapa("callDone"), followup: etapa("followup"), won: etapa("won"), lost: etapa("lost"),
      emAndamento: base.filter((d) => !["won", "lost"].includes(d.stage)).length,
      callsAgendadas: reunioes.length,
      callsFeitas: reunioes.filter((m) => m.status === "Realizada").length,
    },
    comissao: escopo === "pessoa"
      ? { percent, valorCents: percent === null ? null : Math.round((liquidoCents * percent) / 100) }
      : null,
    pessoas: c.actor.isOwner
      ? c.state.members.filter((m) => m.active && funcaoDe(m)).map((m) => ({ id: m.id, nome: m.name, funcao: funcaoDe(m) }))
      : undefined,
  });
}
