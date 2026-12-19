// Gravação idempotente: rodar a importação duas vezes não duplica nada.
// A chave única é (plataforma, pedido); o comprador é unificado por e-mail,
// telefone e documento, com fusão quando duas chaves já apontavam para
// registros diferentes.
import type { Line, NormalInstallment, NormalSale, Platform } from "./tipos";
import { db } from "../d1";
import { converterParaReal } from "./cambio";
import { entraNoCrm } from "./escopo";
import { talvezAvisarVenda } from "./avisar-venda";
import { talvezLiberarMentoria } from "./liberar-mentoria";
import { depois } from "../depois";

const now = () => new Date().toISOString();

// Linhas que entram no banco. Produto fora disso não é importado — não guardo
// dado pessoal de comprador que não vai ser usado (LGPD, minimização).
/** Ids por statement. O D1 recusa lista longa em `IN (?,?,…)`. */
const LOTE_IDS = 50;

/**
 * Quebra uma lista no tamanho que o banco aceita por statement.
 *
 * Existe porque `WHERE id IN (?,?,…)` com a lista inteira estourou o teto de
 * variáveis do D1 numa reconciliação de 30 dias — e o erro só aparece quando a
 * janela cresce, que é justo quando ninguém está olhando.
 */
export function emLotes<T>(itens: T[], tamanho = LOTE_IDS): T[][] {
  if (tamanho < 1) throw new Error("lote tem de ser pelo menos 1");
  const out: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) out.push(itens.slice(i, i + tamanho));
  return out;
}

export const IMPORT_LINES: Line[] = ["MENTORIA", "LTA", "LTG", "RATO_ADS"];
export const BUYER_BASE_LINES: Line[] = ["LTA", "LTG", "RATO_ADS"];

export type ProductRow = {
  platform: Platform; externalId: string; line: Line; inBuyerBase: boolean;
  /** Classificado na tela de Administração, por uma pessoa. Decisão dessas não
   *  é atropelada por regra automática nenhuma. */
  manual: boolean;
};

/** Catálogo em memória para a importação não consultar o banco por venda. */
export async function loadProducts(): Promise<Map<string, ProductRow>> {
  const { results } = await db().prepare("SELECT platform, external_id, line, in_buyer_base, classified_by FROM products").all<{
    platform: Platform; external_id: string; line: Line; in_buyer_base: number; classified_by: string | null;
  }>();
  const map = new Map<string, ProductRow>();
  for (const r of results) {
    map.set(`${r.platform}:${r.external_id}`, {
      platform: r.platform, externalId: r.external_id, line: r.line,
      inBuyerBase: !!r.in_buyer_base, manual: String(r.classified_by ?? "").startsWith("manual:"),
    });
  }
  return map;
}

export async function upsertProduct(p: {
  platform: Platform; externalId: string; name: string; priceCents: number;
  kind?: string | null; status?: string | null; line?: Line; inBuyerBase?: boolean;
  // A lista aprovada manda na linha; sem isso, reclassificar um produto no
  // arquivo nunca chegaria ao banco. Produto fora da lista mantém o que tem.
  aplicarLinha?: boolean;
}) {
  const linha = p.aplicarLinha
    ? ", line=excluded.line, in_buyer_base=excluded.in_buyer_base, classified_at=excluded.synced_at"
    : "";
  const r = await db().prepare(
    `INSERT INTO products (platform,external_id,name,price_cents,kind,status,line,in_buyer_base,first_seen_at,synced_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(platform,external_id) DO UPDATE SET
       name=excluded.name, price_cents=excluded.price_cents, kind=excluded.kind,
       status=excluded.status, synced_at=excluded.synced_at${linha}`,
  ).bind(
    p.platform, p.externalId, p.name, p.priceCents, p.kind ?? null, p.status ?? null,
    p.line ?? "A_CLASSIFICAR", p.inBuyerBase ? 1 : 0, now(), now(),
  ).run();
  return r.meta.changes;
}

/**
 * Produtos classificados na mão, pela tela de Administração. A importação
 * respeita essa escolha: o JSON de classificação é só o ponto de partida, quem
 * manda depois é o que o dono decidiu na tela.
 */
export async function classificadosNaMao(): Promise<Set<string>> {
  const { results } = await db().prepare(
    "SELECT platform, external_id FROM products WHERE classified_by LIKE 'manual:%'",
  ).all<{ platform: string; external_id: string }>();
  return new Set(results.map((r) => `${r.platform}:${r.external_id}`));
}

export type ProdutoDoMapa = {
  platform: Platform; externalId: string; name: string; priceCents: number;
  status: string | null; line: Line; inBuyerBase: boolean;
  manual: boolean; classificadoEm: string | null; classificadoPor: string | null;
  vendas: number; vendasPagas: number; ultimaVenda: string | null; brutoCents: number;
};

/** O mapa inteiro: cada produto das plataformas com a operação dele e o que já vendeu. */
export async function listarProdutos(): Promise<ProdutoDoMapa[]> {
  const { results } = await db().prepare(
    `SELECT p.platform, p.external_id, p.name, p.price_cents, p.status, p.line,
            p.in_buyer_base, p.classified_at, p.classified_by,
            (SELECT COUNT(*) FROM sales s WHERE s.platform = p.platform AND s.product_external_id = p.external_id) AS vendas,
            (SELECT COUNT(*) FROM sales s WHERE s.platform = p.platform AND s.product_external_id = p.external_id AND s.paid_at IS NOT NULL) AS pagas,
            (SELECT MAX(s.created_at) FROM sales s WHERE s.platform = p.platform AND s.product_external_id = p.external_id) AS ultima,
            (SELECT COALESCE(SUM(s.gross_cents),0) FROM sales s WHERE s.platform = p.platform AND s.product_external_id = p.external_id AND s.paid_at IS NOT NULL) AS bruto
       FROM products p
      ORDER BY vendas DESC, p.name`,
  ).all<Record<string, unknown>>();

  return results.map((r) => ({
    platform: r.platform as Platform,
    externalId: String(r.external_id),
    name: String(r.name),
    priceCents: Number(r.price_cents ?? 0),
    status: (r.status as string | null) ?? null,
    line: r.line as Line,
    inBuyerBase: !!r.in_buyer_base,
    manual: String(r.classified_by ?? "").startsWith("manual:"),
    classificadoEm: (r.classified_at as string | null) ?? null,
    classificadoPor: (r.classified_by as string | null) ?? null,
    vendas: Number(r.vendas ?? 0),
    vendasPagas: Number(r.pagas ?? 0),
    ultimaVenda: (r.ultima as string | null) ?? null,
    brutoCents: Number(r.bruto ?? 0),
  }));
}

/**
 * O teto do low ticket desta conta, em centavos.
 *
 * Não é um número inventado: no catálogo das duas plataformas o low ticket vai
 * de R$ 37,90 (Ofertas Globais) a R$ 345,14 (LTG), e a mentoria vai de
 * R$ 2.100,00 a R$ 6.900,39. Entre as duas faixas há um vão de mil por cento,
 * e é dentro dele que esta linha mora.
 *
 * Para que ela serve: produto NOVO numa plataforma nasce "a classificar", e
 * venda de produto a classificar não entra no CRM. Em 26/11 isso deixou de
 * fora uma venda de R$ 3.719,19 ("FE Acompanhamento Individual - AdsBorba",
 * primeira venda do produto) — do MESMO comprador que levou uma Mentoria LTA
 * de R$ 2.100 na TMB cinco minutos antes. O dinheiro ficou invisível
 * esperando alguém abrir o painel e classificar à mão.
 *
 * Acima desta linha, o CRM decide sozinho: é mentoria. Classificar errado para
 * cima tem conserto numa tela (Administração > Produtos); venda que não entra
 * não tem conserto nenhum, porque ninguém sabe que ela existe.
 */
export const TETO_LOW_TICKET = 100_000;

/** Ticket de mentoria: acima do teto do low ticket, nas duas plataformas. */
export const ehTicketDeMentoria = (grossCents: number) => (Number(grossCents) || 0) >= TETO_LOW_TICKET;

/* O JSON de classificação é ponto de partida, não decisão final — está escrito
   no comentário do `classificadosNaMao`. E ele foi montado em 18/11 com o que
   cada produto tinha vendido ATÉ ALI: foi assim que "FE Mentoria - AdsBorba"
   (que a Cakto depois renomeou para "FE Acompanhamento Individual") ficou em
   OUTROS por nunca ter vendido — e, quando vendeu R$ 3.719,19, a venda não
   entrou. Por isso a promoção por ticket vale CONTRA o JSON.
   O que ela não atropela é decisão de GENTE, tomada na tela de Administração
   (`classified_by` começando com `manual:`): ali alguém olhou o produto, com
   venda e tudo, e disse que não é deste CRM. */

/**
 * Põe um produto numa operação. A venda já importada acompanha, senão o
 * financeiro continuaria somando pela linha antiga.
 *
 * Tirar um produto das linhas importadas não apaga venda aqui: quem faz isso é
 * `removerVendasForaDeEscopo()`, na próxima sincronização, para a limpeza ser
 * uma decisão só e sempre a mesma.
 */
export async function classificarProduto(p: {
  platform: Platform; externalId: string; line: Line; inBuyerBase: boolean; por: string;
}) {
  const quando = now();
  const r = await db().batch([
    db().prepare(
      `UPDATE products SET line = ?, in_buyer_base = ?, classified_at = ?, classified_by = ?
        WHERE platform = ? AND external_id = ?`,
    ).bind(p.line, p.inBuyerBase ? 1 : 0, quando, `manual:${p.por}`, p.platform, p.externalId),
    db().prepare(
      "UPDATE sales SET line = ? WHERE platform = ? AND product_external_id = ?",
    ).bind(p.line, p.platform, p.externalId),
  ]);
  return { produto: r[0].meta.changes, vendas: r[1].meta.changes };
}

/** Produtos que apareceram depois da aprovação e ainda esperam classificação. */
export async function pendingProducts() {
  const { results } = await db().prepare(
    `SELECT p.platform, p.external_id, p.name, p.price_cents, p.first_seen_at,
            (SELECT COUNT(*) FROM sales s WHERE s.platform = p.platform AND s.product_external_id = p.external_id) AS vendas
     FROM products p WHERE p.line = 'A_CLASSIFICAR' ORDER BY p.first_seen_at DESC`,
  ).all();
  return results;
}

// ---------------------------------------------------------------------------
// Comprador
// ---------------------------------------------------------------------------
type Keys = { kind: "email" | "phone" | "document"; value: string }[];

function buyerKeys(b: NormalSale["buyer"]): Keys {
  const k: Keys = [];
  if (b.email) k.push({ kind: "email", value: b.email });
  if (b.phone) k.push({ kind: "phone", value: b.phone });
  if (b.document) k.push({ kind: "document", value: b.document });
  return k;
}

/** Junta `perdedor` em `vencedor` e apaga o perdedor. */
async function mergeBuyers(vencedor: string, perdedor: string) {
  if (vencedor === perdedor) return;
  await db().batch([
    db().prepare("UPDATE sales SET buyer_id = ? WHERE buyer_id = ?").bind(vencedor, perdedor),
    db().prepare("UPDATE buyer_identities SET buyer_id = ? WHERE buyer_id = ?").bind(vencedor, perdedor),
    // O vencedor herda o que estiver faltando nele.
    db().prepare(
      `UPDATE buyers SET
         email = COALESCE(email, (SELECT email FROM buyers WHERE id = ?)),
         phone = COALESCE(phone, (SELECT phone FROM buyers WHERE id = ?)),
         document = COALESCE(document, (SELECT document FROM buyers WHERE id = ?)),
         name = CASE WHEN name = '' THEN (SELECT name FROM buyers WHERE id = ?) ELSE name END,
         updated_at = ?
       WHERE id = ?`,
    ).bind(perdedor, perdedor, perdedor, perdedor, now(), vencedor),
    db().prepare("DELETE FROM buyers WHERE id = ?").bind(perdedor),
  ]);
}

/** Acha ou cria o comprador e garante que todas as chaves apontem para ele. */
export async function resolveBuyer(b: NormalSale["buyer"]): Promise<string | null> {
  const keys = buyerKeys(b);
  if (!keys.length) return null;   // sem chave não dá para unificar ninguém

  const encontrados = new Set<string>();
  for (const k of keys) {
    const row = await db().prepare("SELECT buyer_id FROM buyer_identities WHERE kind = ? AND value = ?")
      .bind(k.kind, k.value).first<{ buyer_id: string }>();
    if (row) encontrados.add(row.buyer_id);
  }

  let id: string;
  if (encontrados.size === 0) {
    id = crypto.randomUUID();
    await db().prepare(
      "INSERT INTO buyers (id,name,email,phone,document,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
    ).bind(id, b.name, b.email, b.phone, b.document, now(), now()).run();
  } else {
    // Mais de um registro casou: o mais antigo vence e absorve os outros.
    const ids = [...encontrados];
    const { results } = await db().prepare(
      `SELECT id FROM buyers WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY created_at`,
    ).bind(...ids).all<{ id: string }>();
    id = results[0]?.id ?? ids[0];
    for (const outro of ids) if (outro !== id) await mergeBuyers(id, outro);
    // Preenche campo que estava vazio, sem sobrescrever o que já havia.
    await db().prepare(
      `UPDATE buyers SET name = CASE WHEN name = '' THEN ? ELSE name END,
         email = COALESCE(email, ?), phone = COALESCE(phone, ?), document = COALESCE(document, ?), updated_at = ?
       WHERE id = ?
         AND ((name = '' AND ? <> '') OR (email IS NULL AND ? IS NOT NULL)
           OR (phone IS NULL AND ? IS NOT NULL) OR (document IS NULL AND ? IS NOT NULL))`,
    ).bind(b.name, b.email, b.phone, b.document, now(), id, b.name, b.email, b.phone, b.document).run();
  }

  for (const k of keys) {
    await db().prepare("INSERT OR IGNORE INTO buyer_identities (kind,value,buyer_id,created_at) VALUES (?,?,?,?)")
      .bind(k.kind, k.value, id, now()).run();
  }
  return id;
}

/**
 * Recalcula os agregados do comprador a partir das vendas. Uma passada em SQL
 * no fim da importação; por comprador quando vem de webhook.
 *
 * LTV conta só venda aprovada. Status: chargeback domina reembolso, que domina
 * ativo — quem reembolsou uma de três compras não deixa de ser comprador.
 */
export async function recomputeBuyers(ids?: string[]) {
  // Em lotes: o D1 tem teto de variáveis por statement, e a lista de
  // compradores tocados cresce com a janela da reconciliação. Em 7 dias passava;
  // em 30 estourou com "too many SQL variables" e a Cakto inteira ficou sem
  // reconciliar — erro que só aparece quando a janela aumenta, ou seja, no dia
  // em que mais importa.
  if (ids?.length && ids.length > LOTE_IDS) {
    for (const lote of emLotes(ids)) await recomputeBuyers(lote);
    return;
  }
  const alvo = ids?.length ? ` WHERE id IN (${ids.map(() => "?").join(",")})` : "";
  await db().prepare(
    `UPDATE buyers SET
       lifetime_cents = COALESCE((SELECT SUM(s.gross_cents) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),0),
       purchase_count = COALESCE((SELECT COUNT(*) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),0),
       first_purchase_at = (SELECT MIN(COALESCE(s.paid_at,s.created_at)) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),
       last_purchase_at  = (SELECT MAX(COALESCE(s.paid_at,s.created_at)) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),
       first_utm_source = (SELECT s.utm_source FROM sales s WHERE s.buyer_id = buyers.id AND s.utm_source IS NOT NULL ORDER BY COALESCE(s.paid_at,s.created_at) LIMIT 1),
       first_utm_campaign = (SELECT s.utm_campaign FROM sales s WHERE s.buyer_id = buyers.id AND s.utm_campaign IS NOT NULL ORDER BY COALESCE(s.paid_at,s.created_at) LIMIT 1),
       status = CASE
         WHEN EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'chargeback') THEN 'chargeback'
         WHEN EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'reembolsada') THEN 'reembolsou'
         ELSE 'ativo' END,
       updated_at = ?${alvo}${alvo ? " AND" : " WHERE"} (
         lifetime_cents IS NOT COALESCE((SELECT SUM(s.gross_cents) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),0)
      OR purchase_count IS NOT COALESCE((SELECT COUNT(*) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada'),0)
      OR last_purchase_at IS NOT (SELECT MAX(COALESCE(s.paid_at,s.created_at)) FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'aprovada')
      OR status IS NOT (CASE
           WHEN EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'chargeback') THEN 'chargeback'
           WHEN EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id AND s.status = 'reembolsada') THEN 'reembolsou'
           ELSE 'ativo' END))`,
  ).bind(now(), ...(ids ?? [])).run();

  // Comprador que ficou sem nenhuma venda (produto saiu do escopo) é removido.
  await db().prepare("DELETE FROM buyer_identities WHERE buyer_id IN (SELECT id FROM buyers WHERE purchase_count = 0 AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id))").run();
  await db().prepare("DELETE FROM buyers WHERE purchase_count = 0 AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = buyers.id)").run();
}

// ---------------------------------------------------------------------------
// Venda
// ---------------------------------------------------------------------------
/**
 * `changed` diz se a linha foi realmente escrita.
 *
 * O upsert tem um `WHERE` comparando campo a campo, então passar pelo upsert
 * não significa gravar. Contar toda passagem como "atualizada" escondia o
 * número que importa: quanta escrita a rodada gasta no D1, que é o que cobra e
 * o que derrubou o CRM em 19/11.
 */
export type SaveResult = { saved: boolean; created: boolean; changed: boolean; buyerId: string | null; reason?: string };

export async function upsertSale(sale: NormalSale, catalog: Map<string, ProductRow>): Promise<SaveResult> {
  if (!sale.orderId) return { saved: false, created: false, changed: false, buyerId: null, reason: "pedido sem id" };

  const prod = sale.productExternalId ? catalog.get(`${sale.platform}:${sale.productExternalId}`) : undefined;
  let line = prod?.line ?? "A_CLASSIFICAR";

  /* VENDA DE TICKET ALTO ENTRA SOZINHA.
     Produto novo nasce "a classificar", e antes disto a venda dele ficava de
     fora até alguém abrir o painel — foi o que escondeu R$ 3.719,19 em 26/11.
     Acima do teto do low ticket não há dúvida razoável: é mentoria. A linha é
     gravada NO PRODUTO, e não só nesta venda, por dois motivos: a próxima
     venda dele entra sem passar por aqui, e a limpeza de escopo
     (`removerVendasForaDeEscopo`) precisa concordar — senão ela apagaria a
     venda que acabou de entrar. */
  if (!IMPORT_LINES.includes(line) && sale.productExternalId
      && ehTicketDeMentoria(sale.grossCents) && !prod?.manual) {
    line = "MENTORIA";
    await classificarProduto({
      platform: sale.platform, externalId: sale.productExternalId,
      line, inBuyerBase: false, por: `automatico:ticket>=${TETO_LOW_TICKET / 100}`,
    });
    if (prod) prod.line = line;
    else catalog.set(`${sale.platform}:${sale.productExternalId}`, {
      platform: sale.platform, externalId: sale.productExternalId, line, inBuyerBase: false, manual: false,
    });
    console.log(`[venda] ${sale.platform}:${sale.productExternalId} classificado como MENTORIA por ticket (${(Number(sale.grossCents) || 0) / 100})`);
  }

  // Fora do escopo aprovado: não grava a venda nem o comprador.
  if (!IMPORT_LINES.includes(line)) return { saved: false, created: false, changed: false, buyerId: null, reason: `linha ${line} fora do escopo` };

  const existente = await db().prepare("SELECT id, buyer_id, archived_at, status, deal_id FROM sales WHERE platform = ? AND order_id = ?")
    .bind(sale.platform, sale.orderId).first<{ id: string; buyer_id: string | null; archived_at: string | null; status: string | null; deal_id: string | null }>();

  /* Este é o CRM da mentoria. Low ticket só entra como downsell — comprador
     que já é lead do pipeline — ou registrado na mão pelo closer. Venda que
     não passa aqui não é gravada, não avisa ninguém e não soma no dashboard.
     Quem já estava gravado e não foi arquivado continua passando, para o
     reembolso dele ainda chegar. */
  const jaGravada = !!existente && !existente.archived_at;
  if (!(await entraNoCrm(line, sale.buyer, jaGravada))) {
    return { saved: false, created: false, changed: false, buyerId: null, reason: `${line} sem lead no pipeline` };
  }
  // Venda arquivada cujo comprador virou lead depois é downsell de verdade:
  // volta para o dashboard em vez de ficar escondida para sempre.
  if (existente?.archived_at) {
    await db().prepare("UPDATE sales SET archived_at = NULL WHERE id = ?").bind(existente.id).run();
  }

  const buyerId = existente?.buyer_id ?? (await resolveBuyer(sale.buyer));
  const id = existente?.id ?? crypto.randomUUID();

  // Dólar vira real aqui, no único lugar por onde toda venda passa — webhook,
  // varredura, reconciliação e CSV. Métrica nenhuma sabe de moeda, e uma
  // Mentoria de US$ 1.079,24 entrando como R$ 1.079,24 erra o faturamento em
  // cinco mil reais numa venda só.
  const v = await converterParaReal(sale);

  const r = await db().prepare(
    `INSERT INTO sales (
       id,platform,order_id,product_external_id,product_name,line,buyer_id,
       gross_cents,discount_cents,fee_cents,partner_cents,net_cents,currency,payment_method,installments,
       status,raw_status,created_at,paid_at,refunded_at,chargeback_at,canceled_at,
       utm_source,utm_medium,utm_campaign,utm_term,utm_content,financing_status,source,synced_at,
       original_currency,original_gross_cents,original_net_cents,fx_rate,fx_date
     ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(platform,order_id) DO UPDATE SET
       product_external_id=excluded.product_external_id, product_name=excluded.product_name,
       line=excluded.line, buyer_id=COALESCE(sales.buyer_id,excluded.buyer_id),
       gross_cents=excluded.gross_cents, discount_cents=excluded.discount_cents,
       fee_cents=excluded.fee_cents, partner_cents=excluded.partner_cents, net_cents=excluded.net_cents,
       currency=excluded.currency, original_currency=excluded.original_currency,
       original_gross_cents=excluded.original_gross_cents, original_net_cents=excluded.original_net_cents,
       fx_rate=excluded.fx_rate, fx_date=excluded.fx_date,
       payment_method=excluded.payment_method, installments=excluded.installments,
       status=excluded.status, raw_status=excluded.raw_status,
       paid_at=excluded.paid_at, refunded_at=excluded.refunded_at,
       chargeback_at=excluded.chargeback_at, canceled_at=excluded.canceled_at,
       utm_source=COALESCE(excluded.utm_source,sales.utm_source),
       utm_campaign=COALESCE(excluded.utm_campaign,sales.utm_campaign),
       financing_status=excluded.financing_status, source=excluded.source, synced_at=excluded.synced_at
     WHERE sales.status IS NOT excluded.status OR sales.raw_status IS NOT excluded.raw_status
        OR sales.gross_cents IS NOT excluded.gross_cents OR sales.discount_cents IS NOT excluded.discount_cents
        OR sales.fee_cents IS NOT excluded.fee_cents OR sales.partner_cents IS NOT excluded.partner_cents
        OR sales.net_cents IS NOT excluded.net_cents OR sales.paid_at IS NOT excluded.paid_at
        OR sales.refunded_at IS NOT excluded.refunded_at OR sales.chargeback_at IS NOT excluded.chargeback_at
        OR sales.canceled_at IS NOT excluded.canceled_at OR sales.line IS NOT excluded.line
        OR sales.product_external_id IS NOT excluded.product_external_id OR sales.product_name IS NOT excluded.product_name
        OR sales.payment_method IS NOT excluded.payment_method OR sales.installments IS NOT excluded.installments
        OR sales.financing_status IS NOT excluded.financing_status OR sales.source IS NOT excluded.source
        OR sales.currency IS NOT excluded.currency OR sales.fx_rate IS NOT excluded.fx_rate
        OR sales.original_currency IS NOT excluded.original_currency
        OR (sales.buyer_id IS NULL AND excluded.buyer_id IS NOT NULL)`,
  ).bind(
    id, sale.platform, sale.orderId, sale.productExternalId, sale.productName, line, buyerId,
    v.grossCents, v.discountCents, v.feeCents, v.partnerCents, v.netCents, v.currency,
    sale.paymentMethod, sale.installmentCount, sale.status, sale.rawStatus,
    sale.createdAt, sale.paidAt, sale.refundedAt, sale.chargebackAt, sale.canceledAt,
    sale.utm.source, sale.utm.medium, sale.utm.campaign, sale.utm.term, sale.utm.content,
    sale.financingStatus, sale.origin, now(),
    v.originalCurrency, v.originalGrossCents, v.originalNetCents, v.fxRate, v.fxDate,
  ).run();

  if (sale.installments.length) await upsertInstallments(id, sale.installments);

  /* ATÉ AQUI a venda já está no banco, e é isso que o 200 do webhook promete.
     O que vem abaixo (aviso no celular e liberação de acesso) sai por
     `depois`: acontece neste mesmo request, logo após a resposta, sem a
     plataforma segurando a conexão. Eram uns seis segundos de liberação
     presos no ACK, e plataforma que não recebe 2xx a tempo REENTREGA o
     evento. Ver lib/depois.ts. */

  /* Aviso no celular. Fica depois da gravação de propósito: venda avisada que
     não foi salva é pior do que venda salva que não foi avisada.

     `operacaoCents` é net + partner — o CAIXA DA OPERAÇÃO, que é a base da
     comissão. Não é o bruto, que carrega a taxa da plataforma e o juro do
     parcelamento, nem o líquido sozinho, que já é a fatia do dono depois da
     divisão com os coprodutores (ver `lib/comissao.ts`). */
  const virouAprovada = !existente || existente.status !== "aprovada";
  const avisar = () => talvezAvisarVenda(sale, virouAprovada, v, {
    saleId: id,
    operacaoCents: v.netCents + v.partnerCents,
    /* Venda nova não tem card: o vínculo com o lead é feito depois, quando o
       closer marca WIN na mão, e aí o SDR e o closer recebem a fatia deles
       (ver `gravarVinculos`, em pipeline.ts). Boleto que compensa DEPOIS do
       WIN já tem card, e o closer entra já neste aviso. */
    dealId: existente?.deal_id ?? null,
  });
  depois(`aviso ${sale.platform}:${sale.orderId}`, avisar);

  const escreveu = (r.meta.changes ?? 0) > 0;
  /* Liberação do acesso da mentoria. Fica no mesmo lugar do aviso e DEPOIS da
     gravação, pela mesma razão: comprador liberado numa venda que não foi
     salva é pior do que comprador liberado um minuto mais tarde.

     Entra na fila em vez de chamar direto: a área de membros fora do ar não
     pode perder a venda, e sem fila ninguém saberia quem ficou sem acesso.
     Diferente do aviso, NÃO exige venda criada agora — boleto nasce
     `pendente` e vira `aprovada` com a linha já existindo. */
  depois(`liberação ${sale.platform}:${sale.orderId}`,
    () => talvezLiberarMentoria(sale, line, escreveu || !existente, id));

  return { saved: true, created: !existente, changed: escreveu, buyerId };
}

/**
 * Parcelas. Uma parcela confirmada pelo webhook (estimated = 0) nunca é
 * sobrescrita por uma derivada, senão a reconciliação apagaria o pagamento real.
 */
export async function upsertInstallments(saleId: string, parcelas: NormalInstallment[]) {
  for (const p of parcelas) {
    await db().prepare(
      `INSERT INTO installments (id,sale_id,number,external_id,amount_cents,due_at,paid_at,status,estimated,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(sale_id,number) DO UPDATE SET
         external_id=COALESCE(excluded.external_id,installments.external_id),
         amount_cents=CASE WHEN excluded.estimated = 1 AND installments.estimated = 0 THEN installments.amount_cents ELSE excluded.amount_cents END,
         due_at=CASE WHEN excluded.estimated = 1 AND installments.estimated = 0 THEN installments.due_at ELSE excluded.due_at END,
         paid_at=CASE WHEN excluded.estimated = 1 AND installments.estimated = 0 THEN installments.paid_at ELSE excluded.paid_at END,
         status=CASE WHEN excluded.estimated = 1 AND installments.estimated = 0 THEN installments.status ELSE excluded.status END,
         estimated=CASE WHEN excluded.estimated = 1 AND installments.estimated = 0 THEN 0 ELSE excluded.estimated END,
         updated_at=excluded.updated_at
       WHERE NOT (excluded.estimated = 1 AND installments.estimated = 0)
         AND (installments.status IS NOT excluded.status
           OR installments.amount_cents IS NOT excluded.amount_cents
           OR installments.due_at IS NOT excluded.due_at
           OR installments.paid_at IS NOT excluded.paid_at
           OR installments.estimated IS NOT excluded.estimated
           OR (installments.external_id IS NULL AND excluded.external_id IS NOT NULL))`,
    ).bind(
      crypto.randomUUID(), saleId, p.number, p.externalId ?? null, p.amountCents,
      p.dueAt ?? null, p.paidAt ?? null, p.status, p.estimated ? 1 : 0, now(),
    ).run();
  }
}

/**
 * Apaga venda de produto que saiu do escopo aprovado — reclassificar um
 * produto para fora tem de tirar o dado, não só escondê-lo. Comprador que
 * ficar sem nenhuma compra some junto, que é o certo pela LGPD.
 *
 * **Venda lançada na mão nunca entra aqui**, e isto custou dinheiro na tela:
 * em 26/11 as duas vendas de R$ 5.000 do cartão (as do Nubank, lançadas pelo
 * "Adicionar venda") sumiram do faturamento do mês. O motivo é que elas não
 * têm produto na tabela `products` — ninguém as importou de plataforma
 * nenhuma —, então o `LEFT JOIN` devolvia `p.line IS NULL` e esta rotina as
 * entendia como "produto fora do escopo". A limpeza roda na sincronização de
 * produtos, que é diária: a venda era lançada, aparecia, e horas depois
 * desaparecia sem nada no log.
 *
 * O escopo de um produto é coisa de IMPORTAÇÃO. Venda registrada à mão é
 * decisão de quem registrou, e só sai pela tela.
 */
export async function removerVendasForaDeEscopo() {
  const dentro = IMPORT_LINES.map(() => "?").join(",");
  /* As origens que a importação cria. `manual` fica de fora de propósito. */
  const IMPORTADAS = ["api", "webhook", "csv"];
  const origens = IMPORTADAS.map(() => "?").join(",");
  const { results } = await db().prepare(
    `SELECT s.id FROM sales s
     LEFT JOIN products p ON p.platform = s.platform AND p.external_id = s.product_external_id
     WHERE s.source IN (${origens})
       AND (p.line IS NULL OR p.line NOT IN (${dentro}))`,
  ).bind(...IMPORTADAS, ...IMPORT_LINES).all<{ id: string }>();
  if (!results.length) return { vendas: 0 };

  const ids = results.map((r) => r.id);
  for (const lote of emLotes(ids)) {
    const marcas = lote.map(() => "?").join(",");
    await db().prepare(`DELETE FROM installments WHERE sale_id IN (${marcas})`).bind(...lote).run();
    await db().prepare(`DELETE FROM sales WHERE id IN (${marcas})`).bind(...lote).run();
  }
  await recomputeBuyers();
  return { vendas: ids.length };
}

// ---------------------------------------------------------------------------
// Execução registrada
// ---------------------------------------------------------------------------
/**
 * `recentes` é a sondagem curta da TMB: só a primeira página, de 2 em 2 min.
 * `estornos` é a varredura por status, que acha reembolso de venda antiga.
 */
export async function startRun(platform: Platform, kind: "full" | "reconcile" | "products" | "csv" | "recentes" | "estornos", by: string | null) {
  const id = crypto.randomUUID();
  await db().prepare("INSERT INTO sync_runs (id,platform,kind,started_at,triggered_by) VALUES (?,?,?,?,?)")
    .bind(id, platform, kind, now(), by).run();
  return id;
}

export async function finishRun(id: string, t: { created: number; updated: number; skipped: number; error?: string | null }) {
  await db().prepare("UPDATE sync_runs SET finished_at = ?, created = ?, updated = ?, skipped = ?, error = ? WHERE id = ?")
    .bind(now(), t.created, t.updated, t.skipped, t.error ?? null, id).run();
}

/**
 * Rodada que não achou nada sai do log.
 *
 * A sondagem da TMB roda de 2 em 2 minutos: 720 linhas por dia dizendo "nada
 * mudou" enterram as linhas que importam. Erro e novidade ficam; silêncio não.
 */
export async function descartarRunVazia(id: string) {
  await db().prepare("DELETE FROM sync_runs WHERE id = ? AND created = 0 AND error IS NULL").bind(id).run();
}
