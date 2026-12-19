// Transforma venda de mentoria em oportunidade ganha no pipeline.
//
// O dinheiro continua nas tabelas normalizadas: o documento do CRM recebe só
// contato e oportunidade, para o Kanban e a tela de Leads mostrarem gente de
// verdade sem inflar o JSON (o teto dele é ~4,5 MB).
//
// Idempotente: sales.deal_id guarda o vínculo, então rodar duas vezes não
// duplica card. Mexer no card depois (mover de etapa, anotar) não é desfeito.
import { db } from "../d1";
import { uid, type Channel, type Contact, type Deal, type Receipt, type Sale, type State } from "../crm";
import { avisarComissoes, lerEstado } from "../comissao-aviso";
import { pushConfigurado } from "../push";
/** A mesma janela do aviso de venda nova (ver `avisar-venda.ts`). */
import { JANELA as JANELA_AVISO } from "./avisar-venda";

// O nome da operação no CRM. Mudou de "Mentoria" para cá em 19/11/2026; quem
// mexer nisto tem de mexer junto no documento do CRM e no
// INSTAGRAM_ACCOUNTS_JSON, senão venda e DM passam a abrir uma operação nova.
export const PROJETO_MENTORIA = "Mentoria AdsBorba";

type VendaMentoria = {
  id: string; platform: string; order_id: string; product_name: string;
  gross_cents: number; paid_at: string | null; created_at: string | null;
  utm_source: string | null; utm_campaign: string | null; financing_status: string | null;
  installments: number; payment_method: string | null;
  buyer_id: string | null; buyer_name: string | null; buyer_email: string | null;
  buyer_phone: string | null; buyer_contact_id: string | null;
};

/** utm_source vira canal do CRM; o que não casa fica como Indicação. */
function canal(utm: string | null): Channel {
  const s = (utm || "").toLowerCase();
  if (/insta|^ig$/.test(s)) return "Instagram";
  if (/whats|wpp/.test(s)) return "WhatsApp";
  if (/tiktok|^tt$/.test(s)) return "TikTok";
  if (/mail|klaviyo|activecampaign/.test(s)) return "E-mail";
  if (/site|organic|google|direct/.test(s)) return "Site";
  return "Indicação";
}

const soDigitos = (v: string) => (v || "").replace(/\D/g, "");

/**
 * Casa a venda com um contato que já exista, por e-mail ou telefone, dentro da
 * operação. É a mesma regra de duplicidade que a tela de cadastro usa.
 */
function acharContato(state: State, v: VendaMentoria, projeto: string): Contact | undefined {
  if (v.buyer_contact_id) {
    const porId = state.contacts.find((c) => c.id === v.buyer_contact_id);
    if (porId) return porId;
  }
  const email = (v.buyer_email || "").toLowerCase();
  const fone = soDigitos(v.buyer_phone || "");
  if (!email && !fone) return undefined;
  return state.contacts.find((c) =>
    (c.project ?? projeto) === projeto &&
    ((!!email && c.email.toLowerCase() === email) ||
     (!!fone && fone.length >= 10 && soDigitos(c.phone).endsWith(fone.slice(-10)))));
}

export type ResultadoPipeline = { desarquivados: number; criados: number; vinculados: number; jaExistiam: number; contatosNovos: number; financeiroAtualizado: number; removidos: number; aguardando: number };

type Parcela = { sale_id: string; number: number; amount_cents: number; due_at: string | null; paid_at: string | null; status: string; estimated: number };

/**
 * Recebimentos da venda, para o Financeiro calcular recebido x a receber.
 *
 * Cakto liquida de uma vez: um recebimento no dia do pagamento. TMB é boleto
 * parcelado: um recebimento por parcela efetivamente paga, e o que falta
 * aparece sozinho como diferença para o valor da venda.
 */
function recebimentos(v: VendaMentoria & { fee_cents: number; net_cents: number }, parcelas: Parcela[]): Receipt[] {
  // Id derivado da venda, nunca aleatório: senão cada rodada geraria um
  // documento diferente e a reconciliação gravaria sem nada ter mudado.
  if (v.platform !== "tmb") {
    if (!v.paid_at) return [];
    return [{ id: `rec-${v.id}`, gross: v.gross_cents, fee: v.fee_cents, net: v.net_cents, at: v.paid_at, note: "Recebido na Cakto" }];
  }
  const pagas = parcelas.filter((p) => p.status === "paga" && p.paid_at);
  // Taxa rateada entre as parcelas, para o líquido fechar com o bruto.
  const taxaPorParcela = parcelas.length ? Math.round(v.fee_cents / parcelas.length) : 0;
  return pagas.map((p) => ({
    id: `rec-${v.id}-${p.number}`, gross: p.amount_cents, fee: taxaPorParcela, net: p.amount_cents - taxaPorParcela,
    at: p.paid_at!,
    note: `Parcela ${p.number} de ${parcelas.length}${p.estimated ? " (estimada pelo status da TMB)" : ""}`,
  }));
}

/** Próximo vencimento em aberto; sem parcela, a data do pagamento. */
function vencimento(v: VendaMentoria, parcelas: Parcela[]): string {
  const aberta = parcelas.find((p) => p.status !== "paga" && p.due_at);
  const base = aberta?.due_at || parcelas.at(-1)?.due_at || v.paid_at || v.created_at;
  return (base || new Date().toISOString()).slice(0, 10);
}

function montarVenda(
  dealId: string, v: VendaMentoria & { fee_cents: number; net_cents: number; sale_status: string },
  parcelas: Parcela[],
): Sale {
  return {
    id: `sale-${v.id}`, dealId,
    gross: v.gross_cents, discount: 0, amount: v.gross_cents,
    installments: v.installments || 1,
    method: v.platform === "tmb" ? "Boleto" : (v.payment_method === "pix" ? "Pix" : "Cartão"),
    platform: v.platform === "tmb" ? "TMB" : "Cakto",
    // Sem snapshot de taxa: aqui a taxa é a real da plataforma, não estimada.
    feeSnapshot: null, estimatedFee: v.fee_cents, estimatedNet: v.net_cents,
    due: vencimento(v, parcelas),
    createdAt: v.created_at || v.paid_at || new Date().toISOString(),
    receipts: recebimentos(v, parcelas),
    status: v.sale_status === "reembolsada" || v.sale_status === "chargeback" ? "Estornada" : "Ativa",
  };
}

/**
 * Tira do documento os cards cuja venda não existe mais — produto
 * reclassificado para fora do escopo, ou pedido apagado na origem. Mexe só em
 * card criado pela importação (tem plataforma e pedido em `fields`).
 */
function limparForaDeEscopo(state: State, vivos: Set<string>): number {
  const remover = state.deals.filter((d) => {
    const plataforma = d.fields?.plataforma, pedido = d.fields?.pedido;
    return !!plataforma && !!pedido && !vivos.has(`${plataforma}:${pedido}`);
  });
  if (!remover.length) return 0;

  const ids = new Set(remover.map((d) => d.id));
  state.deals = state.deals.filter((d) => !ids.has(d.id));
  state.sales = state.sales.filter((v) => !ids.has(v.dealId));
  state.tasks = state.tasks.filter((t) => !ids.has(t.dealId));
  state.meetings = state.meetings.filter((m) => !ids.has(m.dealId));
  state.messages = state.messages.filter((m) => !ids.has(m.dealId));
  // Contato sem nenhuma oportunidade restante sai junto.
  const usados = new Set(state.deals.map((d) => d.contactId));
  state.contacts = state.contacts.filter((c) => usados.has(c.id));
  return remover.length;
}

/**
 * Lê as vendas de mentoria aprovadas e devolve o estado com os cards. Não grava
 * — quem grava é o chamador, que controla a revisão do documento.
 */
/**
 * O card que pode receber uma venda da plataforma.
 *
 * É a regra do pipeline manual em uma linha: **só card que já está em WIN**,
 * posto lá por uma pessoa. Nada de criar, nada de mover. Card que já tem venda
 * ativa não recebe outra, senão a mesma pessoa contaria duas vezes.
 *
 * Separada da varredura para poder ser testada sem banco — é a regra que, ao
 * falhar, inventa fechamento que ninguém fez.
 */
export function cardQueRecebeVenda(state: State, contatoId: string): Deal | undefined {
  return state.deals.find((d) =>
    d.contactId === contatoId && d.project === PROJETO_MENTORIA && !d.deletedAt &&
    d.stage === "won" &&
    !state.sales.some((x) => x.dealId === d.id && x.status === "Ativa"));
}

/**
 * Venda nova de lead ARQUIVADO traz o card de volta para o quadro.
 *
 * O reset (ver `lib/reset.ts`) esconde da tela os cards do período anterior.
 * Quando um desses leads compra DEPOIS do reset, esconder o card esconde a
 * venda: em 14/12/2026 o quadro ficou só com Ganho, e uma compra de lead
 * arquivado não apareceria em lugar nenhum do pipeline.
 *
 * Só desarquiva, não move: o pipeline continua 100% manual (ver o caso Diego
 * Fucs acima). O card volta na etapa em que estava; quando uma pessoa marcar
 * Ganho, a venda se vincula sozinha. Venda paga ANTES do reset não mexe em
 * nada, senão a varredura (que relê todas as vendas a cada rodada) desfaria o
 * reset inteiro.
 */
export function desarquivarPorVenda(state: State, contatoId: string, quandoVenda: string, pedido: string, plataforma: string): string[] {
  const r = state.reset;
  if (!r || !r.cards?.length || !(quandoVenda > r.em)) return [];
  const doContato = state.deals.filter((d) => d.contactId === contatoId && r.cards.includes(d.id) && !d.deletedAt);
  if (!doContato.length) return [];
  const ids = new Set(doContato.map((d) => d.id));
  r.cards = r.cards.filter((id) => !ids.has(id));
  for (const d of doContato) {
    d.history = d.history || [];
    d.history.unshift({
      id: uid(), at: new Date().toISOString(), actor: "Importação",
      text: `Lead desarquivado: venda da ${plataforma === "tmb" ? "TMB" : plataforma === "kirvano" ? "Kirvano" : "Cakto"} depois do reset. Pedido ${pedido}.`,
    });
  }
  return [...ids];
}

export async function montarPipelineMentoria(state: State, donoId: string): Promise<{ state: State; resultado: ResultadoPipeline; vinculos: { saleId: string; dealId: string }[] }> {
  type Linha = VendaMentoria & { deal_id: string | null; fee_cents: number; net_cents: number; sale_status: string };
  const { results } = await db().prepare(
    `SELECT s.id, s.platform, s.order_id, s.product_name, s.gross_cents, s.fee_cents, s.net_cents,
            s.status AS sale_status, s.paid_at, s.created_at,
            s.utm_source, s.utm_campaign, s.financing_status, s.installments, s.payment_method,
            s.buyer_id, s.deal_id,
            b.name AS buyer_name, b.email AS buyer_email, b.phone AS buyer_phone, b.contact_id AS buyer_contact_id
     FROM sales s LEFT JOIN buyers b ON b.id = s.buyer_id
     WHERE s.line = 'MENTORIA' AND s.status IN ('aprovada','reembolsada','chargeback')
     ORDER BY COALESCE(s.paid_at, s.created_at)`,
  ).all<Linha>();

  // Parcelas de todas as vendas de uma vez, agrupadas por venda.
  const { results: todasParcelas } = await db().prepare(
    `SELECT i.sale_id, i.number, i.amount_cents, i.due_at, i.paid_at, i.status, i.estimated
     FROM installments i JOIN sales s ON s.id = i.sale_id
     WHERE s.line = 'MENTORIA' ORDER BY i.sale_id, i.number`,
  ).all<Parcela>();
  const porVenda = new Map<string, Parcela[]>();
  for (const p of todasParcelas) {
    const lista = porVenda.get(p.sale_id) ?? [];
    lista.push(p); porVenda.set(p.sale_id, lista);
  }

  const r: ResultadoPipeline = { desarquivados: 0, criados: 0, vinculados: 0, jaExistiam: 0, contatosNovos: 0, financeiroAtualizado: 0, removidos: 0, aguardando: 0 };
  r.removidos = limparForaDeEscopo(state, new Set(results.map((v) => `${v.platform}:${v.order_id}`)));
  const vinculos: { saleId: string; dealId: string }[] = [];

  // A operação precisa existir antes dos cards caírem nela.
  if (!state.projects.includes(PROJETO_MENTORIA)) state.projects.push(PROJETO_MENTORIA);
  const dono = state.members.find((m) => m.id === donoId) ?? state.members[0];
  if (dono && !dono.projects?.includes(PROJETO_MENTORIA)) dono.projects = [...(dono.projects ?? []), PROJETO_MENTORIA];

  for (const v of results) {
    const parcelas = porVenda.get(v.id) ?? [];

    // Card já criado numa rodada anterior: o que o time mexeu nele fica, mas o
    // financeiro é refrescado, porque parcela nova pode ter sido paga.
    if (v.deal_id && state.deals.some((d) => d.id === v.deal_id)) {
      r.jaExistiam++;
      const cardDaVenda = state.deals.find((d) => d.id === v.deal_id);
      if (cardDaVenda) r.desarquivados += desarquivarPorVenda(state, cardDaVenda.contactId, v.paid_at || v.created_at || "", v.order_id, v.platform).length;
      const atual = montarVenda(v.deal_id, v, parcelas);
      const i = state.sales.findIndex((x) => x.id === atual.id);
      if (i >= 0) {
        if (JSON.stringify(state.sales[i]) !== JSON.stringify(atual)) { state.sales[i] = atual; r.financeiroAtualizado++; }
      } else { state.sales.push(atual); r.financeiroAtualizado++; }
      continue;
    }

    let contato = acharContato(state, v, PROJETO_MENTORIA);
    if (contato) r.desarquivados += desarquivarPorVenda(state, contato.id, v.paid_at || v.created_at || "", v.order_id, v.platform).length;

    /* O pipeline é 100% manual desde 20/11/2026.
     *
     * Antes, a venda que chegava da TMB ou da Cakto CRIAVA um card em WIN, ou
     * MOVIA para WIN o card que a equipe já trabalhava. Foi o que aconteceu
     * com o Diego Fucs: o card pulou sozinho para Call feita no instante em
     * que a venda caiu, e o closer encontrou um fechamento que ele não tinha
     * registrado. Criou 116 cards em WIN sem SDR e sem closer, que ninguém
     * pediu e que ninguém trabalhou.
     *
     * Agora quem move o card é gente. A venda entra em Vendas e em
     * Compradores do mesmo jeito, e o que o cron faz aqui é só costurar as
     * duas pontas: se o closer JÁ marcou WIN na mão, a venda é vinculada ao
     * card e aparece na ficha do lead. Se o WIN ainda não veio, a venda espera
     * — e será vinculada na rodada seguinte ao fechamento, sem que ninguém
     * precise fazer nada.
     */
    const cardGanhoNaMao = contato && cardQueRecebeVenda(state, contato.id);

    if (cardGanhoNaMao) {
      const quandoVenda = v.paid_at || v.created_at || new Date().toISOString();
      /* O líquido da plataforma vence o que tiver no card: a plataforma sabe o
         que caiu na conta. A diferença fica no histórico. */
      const liquidoReal = v.net_cents || v.gross_cents;
      if (cardGanhoNaMao.value && cardGanhoNaMao.value !== liquidoReal) {
        cardGanhoNaMao.history.unshift({
          id: uid(), at: quandoVenda, actor: "Importação",
          text: `Valor líquido ajustado de ${(cardGanhoNaMao.value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} para ${(liquidoReal / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} pela ${v.platform === "tmb" ? "TMB" : "Cakto"}.`,
        });
      }
      cardGanhoNaMao.value = liquidoReal;
      if (!cardGanhoNaMao.product) cardGanhoNaMao.product = v.product_name || "Mentoria";
      if (!cardGanhoNaMao.campaign) cardGanhoNaMao.campaign = v.utm_campaign || "";
      cardGanhoNaMao.updatedAt = quandoVenda;
      cardGanhoNaMao.history.unshift({
        id: uid(), at: quandoVenda, actor: "Importação",
        text: `Venda da ${v.platform === "tmb" ? "TMB" : "Cakto"} vinculada a este lead. Pedido ${v.order_id}.`,
      });
      state.sales.push(montarVenda(cardGanhoNaMao.id, v, parcelas));
      vinculos.push({ saleId: v.id, dealId: cardGanhoNaMao.id });
      r.vinculados++;
      if (v.buyer_id && !v.buyer_contact_id) {
        await db().prepare("UPDATE buyers SET contact_id = ?, moved_to_pipeline_at = COALESCE(moved_to_pipeline_at, ?), updated_at = ? WHERE id = ?")
          .bind(contato!.id, new Date().toISOString(), new Date().toISOString(), v.buyer_id).run();
      }
      continue;
    }

    // Sem card ganho na mão: a venda fica aguardando. O contato existente
    // ganha o que faltava (e-mail, telefone), porque é por eles que o vínculo
    // vai acontecer quando o closer fechar.
    if (contato) {
      if (!contato.email && v.buyer_email) contato.email = v.buyer_email;
      if (!contato.phone && v.buyer_phone) contato.phone = v.buyer_phone;
      r.aguardando++;
    } else {
      r.aguardando++;
    }
  }

  return { state, resultado: r, vinculos };
}

/**
 * Grava o vínculo venda -> card depois que o documento foi salvo.
 *
 * E avisa quem passou a ter fatia. Este é o SEGUNDO disparo do aviso de
 * comissão, e o que faz o recurso valer na prática: quando a venda entrou ela
 * não tinha card, então só o dono e os sêniores receberam número. Agora o card
 * existe, o SDR e o closer dele têm fatia, e o Desempenho passa a mostrá-la no
 * mesmo instante — o aviso e o painel mudam juntos, que é a única forma de a
 * conversa sobre comissão fechar.
 *
 * `avisarComissoes` fala só com quem ENTROU ou com quem MUDOU de valor, pela
 * marca em `sale_commissions`: ninguém recebe duas vezes o mesmo aviso.
 */
export async function gravarVinculos(vinculos: { saleId: string; dealId: string }[]) {
  for (const v of vinculos) {
    await db().prepare("UPDATE sales SET deal_id = ? WHERE id = ?").bind(v.dealId, v.saleId).run();
  }
  if (!vinculos.length || !pushConfigurado()) return;
  try {
    const state = await lerEstado();
    if (!state) return;
    for (const v of vinculos) {
      const linha = await db().prepare(
        "SELECT net_cents, partner_cents, product_name, paid_at, original_currency FROM sales WHERE id = ? AND status = 'aprovada' AND archived_at IS NULL",
      /* O `.bind` faltava aqui até 14/12: o `?` sem valor fazia o D1 recusar
         a consulta, o `catch` de baixo engolia, e nenhum vínculo de venda com
         card avisou ninguém desde que este trecho existe. */
      ).bind(v.saleId).first<{ net_cents: number; partner_cents: number; product_name: string | null; paid_at: string | null; original_currency: string | null }>();
      if (!linha) continue;
      /* Venda antiga que só agora foi casada com um card não acorda o celular
         de ninguem: a janela é a mesma do aviso de venda nova. O painel mostra
         a comissão de qualquer forma — o que não acontece é o aviso. */
      const pago = Date.parse(linha.paid_at ?? "");
      if (!Number.isFinite(pago) || Date.now() - pago > JANELA_AVISO) continue;
      await avisarComissoes(state, {
        saleId: v.saleId,
        operacaoCents: Number(linha.net_cents ?? 0) + Number(linha.partner_cents ?? 0),
        produto: linha.product_name || "Mentoria",
        dealId: v.dealId,
        moedaOriginal: linha.original_currency,
      });
    }
  } catch { /* o vínculo já está gravado; o aviso é o extra */ }
}
