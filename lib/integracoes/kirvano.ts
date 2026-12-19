// Normalizador da Kirvano.
//
// A Kirvano manda o corpo FLAT (sem `data`), o evento em `event` e os itens
// numa lista — o order bump vem como item a mais da MESMA venda, e não como
// pedido separado, que é o jeito da Cakto.
//
// Por isso este arquivo devolve UMA LISTA de vendas, e não uma só: o CRM
// guarda uma linha por produto, e juntar o bump no principal poria o dinheiro
// do RatoAds Vitalício dentro do faturamento do LTG. O `orderId` do bump leva
// o id da oferta junto (`<sale_id>:<offer_id>`) para a chave
// `(platform, orderId)` continuar única e a reentrega continuar deduplicando.
//
// SOBRE O CONTRATO: a Kirvano não publica schema do webhook. Os nomes de
// campo abaixo vieram do parser que já recebe Kirvano em produção
// (`ltg/backend/app/api/webhook/purchase/route.ts`) e são lidos de forma
// tolerante, com alternativas. Até um evento real passar por aqui, trate
// `productName` e `grossCents` como o que mais pode mudar.
import {
  cleanName, normalizeDocument, normalizeEmail, normalizePhone, toCents, toIso,
  type NormalSale, type SaleStatus,
} from "./tipos";

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s && s !== "null" && s !== "undefined" ? s.slice(0, 200) : null;
};

/**
 * Evento -> status da venda.
 *
 * `PIX_GENERATED` e `BANK_SLIP_GENERATED` são venda PENDENTE e não aprovada:
 * o Pix gerado e não pago é a maior parte do volume de um low ticket, e
 * contá-lo como aprovada inflaria o faturamento em dezenas por cento.
 *
 * `ABANDONED_CART` não é venda e devolve `null` — quem chama descarta.
 */
const STATUS: Record<string, SaleStatus | null> = {
  SALE_APPROVED: "aprovada",
  SUBSCRIPTION_RENEWED: "aprovada",
  SALE_REFUNDED: "reembolsada",
  SALE_CHARGEBACK: "chargeback",
  SALE_MED: "chargeback",
  SALE_REFUSED: "recusada",
  SUBSCRIPTION_CANCELED: "cancelada",
  SUBSCRIPTION_EXPIRED: "cancelada",
  PIX_GENERATED: "pendente",
  PIX_EXPIRED: "cancelada",
  NUPAY_GENERATED: "pendente",
  NUPAY_EXPIRED: "cancelada",
  PICPAY_GENERATED: "pendente",
  PICPAY_EXPIRED: "cancelada",
  BANK_SLIP_GENERATED: "pendente",
  BANK_SLIP_EXPIRED: "cancelada",
  ABANDONED_CART: null,
};

export function statusDoEvento(evento: string): SaleStatus | null {
  const e = evento.trim().toUpperCase();
  if (e in STATUS) return STATUS[e];
  // Contrato sem schema publicado: evento novo cai no texto antes de virar
  // "pendente" calado. Um SALE_ALGO_APROVADO futuro tem que entrar como venda.
  if (e.includes("APPROVED") || e.includes("RENEWED")) return "aprovada";
  if (e.includes("REFUND")) return "reembolsada";
  if (e.includes("CHARGEBACK")) return "chargeback";
  if (e.includes("REFUSED")) return "recusada";
  if (e.includes("CANCEL") || e.includes("EXPIRED")) return "cancelada";
  return "pendente";
}

/** O id da venda. É ele que o CRM usa como chave, junto do item. */
export function saleId(body: Obj): string {
  return String(body.sale_id ?? body.saleId ?? body.id ?? body.checkout_id ?? "").trim();
}

/**
 * Itens da venda, do jeito que a Kirvano manda.
 *
 * Quando a lista não vem (ou vem vazia), cai num item único montado do corpo:
 * venda sem item ainda é venda, e perdê-la é pior do que guardá-la com o nome
 * do produto vazio — que o catálogo acusa depois.
 */
function itens(body: Obj): Obj[] {
  const lista = body.products ?? body.items ?? body.offers;
  if (Array.isArray(lista) && lista.length) return lista.map(obj);
  return [{
    id: body.product_id ?? null,
    offer_id: body.offer_id ?? null,
    name: body.product_name ?? body.offer_name ?? "",
    price: body.total_price ?? body.total ?? body.amount ?? null,
    is_order_bump: false,
  }];
}

const ehBump = (it: Obj) =>
  it.is_order_bump === true || it.isOrderBump === true ||
  String(it.type ?? "").toLowerCase().includes("bump");

/**
 * Comissão de coprodutor e afiliado, quando a Kirvano mandar.
 *
 * Hoje não se sabe se ela manda — por isso o retorno é `null` quando não
 * acha, e quem chama trata líquido como bruto menos taxa. É melhor assumir
 * que TUDO é dele e corrigir na reconciliação do que inventar um rateio.
 * Em produto coproduzido isso superestima o líquido; está anotado no
 * `docs/migracao-kirvano.md`.
 */
function repartir(body: Obj): { dele: number; parceiros: number } | null {
  const linhas = body.commissions ?? body.comissoes ?? body.splits;
  if (!Array.isArray(linhas) || !linhas.length) return null;
  let dele = 0, parceiros = 0, achou = false;
  for (const c of linhas.map(obj)) {
    const valor = toCents(c.value ?? c.amount ?? c.commissionValue ?? c.total);
    const tipo = String(c.type ?? c.role ?? "").toLowerCase();
    if (tipo.includes("producer") && !tipo.includes("co")) { dele += valor; achou = true; }
    else parceiros += valor;
  }
  return achou ? { dele, parceiros } : null;
}

/**
 * Uma venda da Kirvano vira N linhas: a principal e uma por order bump.
 *
 * Devolve lista vazia quando o evento não é venda (carrinho abandonado) ou
 * quando não há `sale_id` — sem chave não dá para deduplicar, e gravar sem
 * chave é duplicar na primeira reentrega.
 */
export function normalize(body: Obj, origin: "api" | "webhook"): NormalSale[] {
  const evento = String(body.event ?? body.status ?? "");
  const status = statusDoEvento(evento);
  if (status === null) return [];

  const id = saleId(body);
  if (!id) return [];

  const cliente = obj(body.customer ?? body.buyer ?? body.cliente);
  const pagamento = obj(body.payment);
  const utm = obj(body.utm ?? body.utms);
  const divisao = repartir(body);

  const criadoEm = toIso(body.created_at ?? body.createdAt);
  const pagoEm = status === "aprovada"
    ? toIso(pagamento.finished_at ?? body.paid_at ?? body.approved_date ?? body.created_at)
    : null;

  const lista = itens(body);
  // O total da venda é do pedido inteiro; o preço de cada item é do item. Só
  // quando o item não traz preço o total entra, e aí só no principal — senão
  // uma venda com bump contaria o total duas vezes.
  const total = toCents(body.total_price ?? body.total ?? body.amount);
  const taxa = toCents(body.fee ?? body.fees ?? body.total_fee);

  return lista.map((it, i) => {
    const bump = ehBump(it);
    const precoItem = toCents(it.price ?? it.total_price ?? it.amount);
    const bruto = precoItem || (bump ? 0 : total);
    // A taxa vem do pedido, não do item: fica toda na linha principal para
    // não ser contada uma vez por item.
    const taxaItem = bump ? 0 : taxa;

    const ofertaId = str(it.offer_id ?? it.offerId);
    return {
      platform: "kirvano" as const,
      orderId: bump || i > 0 ? `${id}:${ofertaId ?? i}` : id,
      productExternalId: str(it.id ?? it.product_id) ?? ofertaId,
      productName: cleanName(it.name ?? it.description ?? it.product_name ?? it.offer_name),
      grossCents: bruto,
      discountCents: bump ? 0 : toCents(body.discount ?? body.total_discount),
      feeCents: taxaItem,
      partnerCents: bump ? 0 : (divisao?.parceiros ?? 0),
      netCents: bump ? bruto : (divisao?.dele ?? bruto - taxaItem),
      currency: String(body.currency ?? "BRL").toUpperCase(),
      paymentMethod: str(body.payment_method ?? pagamento.method ?? body.paymentMethod),
      installmentCount: Number(body.installments ?? pagamento.installments ?? 1) || 1,
      status,
      rawStatus: evento || null,
      createdAt: criadoEm,
      paidAt: pagoEm,
      refundedAt: status === "reembolsada" ? (toIso(body.refunded_at) ?? criadoEm) : null,
      chargebackAt: status === "chargeback" ? (toIso(body.chargeback_at) ?? criadoEm) : null,
      canceledAt: status === "cancelada" ? (toIso(body.canceled_at) ?? criadoEm) : null,
      utm: {
        source: str(utm.utm_source ?? utm.src ?? body.utm_source),
        medium: str(utm.utm_medium ?? body.utm_medium),
        campaign: str(utm.utm_campaign ?? body.utm_campaign),
        term: str(utm.utm_term ?? body.utm_term),
        content: str(utm.utm_content ?? body.utm_content),
      },
      financingStatus: null,
      buyer: {
        name: cleanName(cliente.name ?? cliente.full_name),
        email: normalizeEmail(cliente.email),
        phone: normalizePhone(cliente.phone_number ?? cliente.phone),
        document: normalizeDocument(cliente.document ?? cliente.doc ?? cliente.cpf),
      },
      // Cartão parcelado na Kirvano é liquidado de uma vez, como na Cakto:
      // não vira cronograma de parcela.
      installments: [],
      origin,
    };
  });
}
