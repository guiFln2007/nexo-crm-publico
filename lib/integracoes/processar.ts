// Processamento de um evento de webhook, independente de como ele chegou.
//
// Dois caminhos usam isto: o endpoint local /api/webhooks/* (quando o CRM
// recebe direto) e o poller do relay na Vercel. A lógica é a mesma, então
// mora aqui e não dentro da rota.
import { db } from "../d1";
import * as cakto from "./cakto";
import * as kirvano from "./kirvano";
import * as tmb from "./tmb";
import { upsertInstallments } from "./gravar";
import { saveOne } from "./sincronizar";
import { toCents, toIso, type NormalSale, type Platform } from "./tipos";

const now = () => new Date().toISOString();

/** Registra o evento. Insert que falha por chave repetida é a deduplicação. */
export async function registrarEvento(
  platform: Platform, eventoId: string, evento: string | null, assinaturaOk: boolean, hashCorpo: string,
): Promise<{ novo: boolean }> {
  try {
    await db().prepare(
      "INSERT INTO webhook_events (id,platform,external_event_id,event,signature_ok,body_hash,received_at) VALUES (?,?,?,?,?,?,?)",
    ).bind(crypto.randomUUID(), platform, eventoId, evento, assinaturaOk ? 1 : 0, hashCorpo, now()).run();
    return { novo: true };
  } catch { return { novo: false }; }
}

export async function concluirEvento(platform: Platform, eventoId: string, erro?: string) {
  await db().prepare("UPDATE webhook_events SET processed_at = ?, error = ? WHERE platform = ? AND external_event_id = ?")
    .bind(now(), erro ?? null, platform, eventoId).run();
}

export function nomeDoEvento(platform: Platform, body: Record<string, unknown>): string | null {
  const v = body.event ?? body.evento ?? body.type ?? body.status ?? null;
  if (v) return String(v).slice(0, 80);
  if (platform === "tmb") return body.parcela_id ? "financeiro" : "vendas";
  return null;
}

export function idDoEvento(platform: Platform, body: Record<string, unknown>, hashCorpo: string): string {
  const data = (body.data ?? body) as Record<string, unknown>;
  if (platform === "cakto") return String(data.id ?? body.id ?? `hash:${hashCorpo.slice(0, 32)}`);
  if (platform === "kirvano") {
    /* A MESMA venda volta em SALE_APPROVED, SALE_REFUNDED e SALE_CHARGEBACK
       com o mesmo `sale_id`. Sem o evento na chave, o reembolso entraria
       como repetição da aprovação e seria descartado — e o acesso ficaria
       liberado para quem pediu o dinheiro de volta. Mesma chave que o relay
       usa do outro lado (`venda:<sale_id>:<event>`), e de propósito. */
    const venda = kirvano.saleId(body);
    const evento = String(body.event ?? body.status ?? "").toUpperCase();
    return venda ? `venda:${venda}:${evento}` : `hash:${hashCorpo.slice(0, 32)}`;
  }
  if (platform === "tmb") {
    const parcela = data.parcela_id ?? body.parcela_id;
    if (parcela) return `parcela:${parcela}:${data.status_pagamento ?? ""}`;
    return `pedido:${data.pedido ?? data.pedido_id ?? body.pedido ?? ""}:${data.status_pedido ?? ""}`;
  }
  return String(data.id ?? data.order_id ?? data.transaction_id ?? `hash:${hashCorpo.slice(0, 32)}`);
}

/**
 * Aplica o evento no banco.
 *
 * A regra da mentoria vale aqui também: a venda só vira receita de mentoria
 * se o produto estiver na linha Mentoria (Cakto) ou vier da TMB. Quem decide
 * isso é `upsertSale`, pela linha do produto no catálogo.
 */
export async function processarEvento(platform: Platform, evento: string | null, body: Record<string, unknown>) {
  const data = (body.data ?? body) as Record<string, unknown>;

  if (platform === "cakto") {
    const sale = cakto.normalize(data, "webhook");
    if (!sale.orderId) throw new Error("evento sem id de pedido");
    return await saveOne(sale);
  }

  if (platform === "kirvano") {
    /* Uma venda da Kirvano vira N linhas: a principal e uma por order bump,
       porque a plataforma manda o bump como item da mesma venda e o CRM
       guarda uma linha por produto. Juntar poria o dinheiro do RatoAds
       Vitalício dentro do faturamento do LTG. */
    const vendas = kirvano.normalize(body, "webhook");
    if (!vendas.length) {
      /* Carrinho abandonado e evento sem `sale_id` não são venda. Não é
         erro: erro faz o relay retentar para sempre o mesmo evento. */
      return { ignorado: String(body.event ?? "sem evento") };
    }
    const salvos = [];
    for (const venda of vendas) salvos.push(await saveOne(venda));
    return { itens: salvos.length, principal: salvos[0] };
  }

  if (platform === "tmb") {
    // Webhook Financeiro: atualiza UMA parcela de um pedido já importado.
    const parcelaId = data.parcela_id ?? body.parcela_id;
    if (parcelaId) {
      const pedido = String(data.pedido_id ?? body.pedido_id ?? "");
      const venda = await db().prepare("SELECT id FROM sales WHERE platform = 'tmb' AND order_id = ?")
        .bind(pedido).first<{ id: string }>();
      if (!venda) throw new Error(`pedido ${pedido} ainda não importado`);
      const numero = Number(data.parcela ?? 0) || 1;
      await upsertInstallments(venda.id, [{
        number: numero, externalId: String(parcelaId),
        amountCents: toCents(data.valor_parcela_sem_juros ?? data.valor_parcela),
        dueAt: toIso(data.vencimento_parcela), paidAt: toIso(data.data_pagamento),
        status: tmb.installmentStatus(String(data.status_pagamento ?? "")),
        estimated: false,   // confirmado pela TMB: a reconciliação não sobrescreve
      }]);
      return { parcela: numero, venda: venda.id };
    }
    const sale = tmb.normalize({ ...data, pedido_id: data.pedido_id ?? data.pedido }, "webhook");
    if (!sale.orderId) throw new Error("evento sem pedido");
    return await saveOne(sale);
  }

  if (platform === "zuptos") {
    const sale = normalizeZuptos(data);
    if (!sale.orderId) throw new Error("payload da Zuptos sem id de pedido reconhecível");
    return await saveOne(sale);
  }

  throw new Error(`plataforma ${platform} sem processamento definido`);
}

/** Mapeador tolerante da Zuptos, até a plataforma publicar o contrato. */
export function normalizeZuptos(d: Record<string, unknown>): NormalSale {
  const pick = (...ks: string[]) => { for (const k of ks) if (d[k] != null && d[k] !== "") return d[k]; return null; };
  const cliente = (d.customer ?? d.cliente ?? d.buyer ?? {}) as Record<string, unknown>;
  const produto = (d.product ?? d.produto ?? d.offer ?? {}) as Record<string, unknown>;
  const bruto = toCents(pick("amount", "valor", "total", "value"));
  const taxa = toCents(pick("fee", "fees", "taxa"));
  const raw = String(pick("status", "order_status", "situacao") ?? "");
  const aprovado = /paid|aprovad|approved|pago/i.test(raw);
  return {
    platform: "zuptos",
    orderId: String(pick("id", "order_id", "pedido_id", "transaction_id") ?? ""),
    productExternalId: produto.id != null ? String(produto.id) : (d.product_id != null ? String(d.product_id) : null),
    productName: String(produto.name ?? produto.nome ?? d.product_name ?? "").trim().slice(0, 160),
    grossCents: bruto, discountCents: toCents(pick("discount", "desconto")), feeCents: taxa, partnerCents: 0, netCents: bruto - taxa,
    currency: String(pick("currency", "moeda") ?? "BRL"),
    paymentMethod: pick("payment_method", "paymentMethod", "forma_pagamento") as string | null,
    installmentCount: Number(pick("installments", "parcelas") ?? 1) || 1,
    status: aprovado ? "aprovada" : /refund|reembols/i.test(raw) ? "reembolsada" : /chargeback/i.test(raw) ? "chargeback" : /cancel/i.test(raw) ? "cancelada" : "pendente",
    rawStatus: raw || null,
    createdAt: toIso(pick("created_at", "createdAt", "criado_em")), paidAt: toIso(pick("paid_at", "paidAt", "pago_em")),
    refundedAt: toIso(pick("refunded_at")), chargebackAt: toIso(pick("chargeback_at")), canceledAt: toIso(pick("canceled_at")),
    utm: {
      source: (d.utm_source as string) ?? null, medium: (d.utm_medium as string) ?? null,
      campaign: (d.utm_campaign as string) ?? null, term: (d.utm_term as string) ?? null, content: (d.utm_content as string) ?? null,
    },
    financingStatus: null,
    buyer: {
      name: String(cliente.name ?? cliente.nome ?? "").trim().slice(0, 160),
      email: typeof (cliente.email ?? d.email) === "string" ? String(cliente.email ?? d.email).trim().toLowerCase() : null,
      phone: fone(cliente.phone ?? cliente.telefone ?? d.phone),
      document: doc(cliente.document ?? cliente.documento ?? cliente.cpf ?? d.document),
    },
    installments: [],
    origin: "webhook",
  };
}

function fone(v: unknown) {
  let d = String(v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 && d.length <= 15 ? `+${d}` : null;
}
function doc(v: unknown) {
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length === 11 || d.length === 14 ? d : null;
}

export async function sha256(valor: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(valor));
  return [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
