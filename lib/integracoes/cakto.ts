// Cliente da API pública da Cakto + verificação do webhook.
import { db } from "../d1";
import { env } from "cloudflare:workers";
import { cleanName, normalizeDocument, normalizeEmail, normalizePhone, toCents, toIso, type NormalSale, type SaleStatus } from "./tipos";

const BASE = "https://api.cakto.com.br";
const ORDER_PAGE = 500;      // teto do endpoint de pedidos
const PRODUCT_PAGE = 200;

type Cred = { id: string; secret: string };
function cred(): Cred {
  const e = env as unknown as Record<string, string | undefined>;
  const id = e.CAKTO_CLIENT_ID, secret = e.CAKTO_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Configure CAKTO_CLIENT_ID e CAKTO_CLIENT_SECRET no .dev.vars.");
  return { id, secret };
}

/**
 * O token da Cakto, guardado onde sobrevive ao fim da requisição.
 *
 * O token vale 10 horas, mas a memória de um Worker não: cada invocação de
 * cron pode cair num isolate novo, com a variável de módulo zerada. O efeito
 * era pedir token DE NOVO a cada rodada — e o `/token/` da Cakto limita por
 * origem, com todos os Workers da Cloudflare saindo por um punhado de IPs
 * compartilhados. Resultado: 429 contínuo a partir de 19/11 03:00 UTC, com a
 * reconciliação da Cakto parada por 18 horas sem ninguém ver.
 *
 * Agora o token mora no D1. A memória do isolate continua sendo o primeiro
 * degrau (é de graça), o banco é o segundo, e a rede é o último.
 */
let cache: { token: string; expires: number } | null = null;

const TABELA = `CREATE TABLE IF NOT EXISTS integration_cache (
  chave TEXT PRIMARY KEY, valor TEXT NOT NULL, expira_em INTEGER NOT NULL)`;

async function lerDoBanco(): Promise<{ token: string; expires: number } | null> {
  try {
    await db().prepare(TABELA).run();
    const row = await db().prepare("SELECT valor, expira_em FROM integration_cache WHERE chave = 'cakto_token'")
      .first<{ valor: string; expira_em: number }>();
    if (!row) return null;
    return { token: row.valor, expires: row.expira_em };
  } catch { return null; }
}

async function gravarNoBanco(token: string, expires: number) {
  try {
    await db().prepare(TABELA).run();
    await db().prepare(
      `INSERT INTO integration_cache (chave, valor, expira_em) VALUES ('cakto_token', ?, ?)
       ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, expira_em = excluded.expira_em`,
    ).bind(token, expires).run();
  } catch { /* cache é otimização, não pode derrubar a importação */ }
}

/** Pede token novo, com paciência no 429 e dizendo o motivo quando falha. */
async function pedirToken(): Promise<{ token: string; expires: number }> {
  const { id, secret } = cred();
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const r = await fetch(`${BASE}/public_api/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: secret }),
    });
    if (r.status === 429) {
      // O corpo da Cakto diz quantos segundos faltam; sem ele, recuo dobrado.
      const corpo = await r.text().catch(() => "");
      const header = Number(r.headers.get("retry-after") || 0);
      const doCorpo = Number(/(\d+)\s*second/i.exec(corpo)?.[1] || 0);
      const espera = Math.min(Math.max(header, doCorpo, 2 ** tentativa * 3), 45);
      if (tentativa === 3) throw new Error(`Cakto limitou o /token/ (429) após 4 tentativas: ${corpo.slice(0, 160)}`);
      await new Promise((f) => setTimeout(f, espera * 1000));
      continue;
    }
    if (!r.ok) {
      const corpo = await r.text().catch(() => "");
      throw new Error(`Cakto recusou as credenciais (${r.status}): ${corpo.slice(0, 160)}`);
    }
    const j = (await r.json()) as { access_token: string; expires_in?: number };
    return { token: j.access_token, expires: Date.now() + (j.expires_in ?? 36_000) * 1000 };
  }
  throw new Error("Cakto limitou o /token/ (429).");
}

// Renovar com uma hora de folga dá quatro rodadas do cron de 15 minutos para
// conseguir token novo antes de o atual virar inútil. Com o teto do `/token/`
// sendo por IP e o IP sendo compartilhado com todo mundo que roda em Workers,
// uma tentativa só na hora do vencimento é aposta; quatro é margem.
const FOLGA_MS = 60 * 60_000;

export async function token(): Promise<string> {
  const agora = Date.now();
  if (cache && cache.expires > agora + FOLGA_MS) return cache.token;

  const salvo = cache && cache.expires > agora ? cache : await lerDoBanco();
  if (salvo && salvo.expires > agora + FOLGA_MS) { cache = salvo; return salvo.token; }

  try {
    const novo = await pedirToken();
    cache = novo;
    await gravarNoBanco(novo.token, novo.expires);
    return novo.token;
  } catch (e) {
    // Falhou a renovação: o token que está aqui ainda vale por até uma hora, e
    // seguir com ele é melhor do que não importar venda nenhuma. Só desiste
    // quando não há token algum, ou quando o que há já venceu de fato.
    if (salvo && salvo.expires > agora + 30_000) { cache = salvo; return salvo.token; }
    throw e;
  }
}

/** Esquece o token guardado. Usado quando a Cakto devolve 401. */
async function esquecerToken() {
  cache = null;
  try { await db().prepare("DELETE FROM integration_cache WHERE chave = 'cakto_token'").run(); } catch { /* ok */ }
}

/** GET com tratamento de 429: a Cakto responde Retry-After em segundos. */
async function get(path: string, query: Record<string, string | number | undefined> = {}) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${await token()}` } });
    if (r.status === 429) {
      const espera = Math.min(Number(r.headers.get("retry-after") || 5), 60);
      await new Promise((f) => setTimeout(f, (espera + 1) * 1000));
      continue;
    }
    if (r.status === 401) { await esquecerToken(); if (tentativa === 0) continue; }
    if (!r.ok) throw new Error(`Cakto ${path} devolveu ${r.status}.`);
    return r.json() as Promise<{ count: number; next: string | null; results: Record<string, unknown>[] }>;
  }
  throw new Error(`Cakto ${path}: limite de requisição persistente.`);
}

export type CaktoProduct = { id: string; name: string; price: number; type: string; status: string; currency: string };

export async function listProducts(): Promise<CaktoProduct[]> {
  const out: CaktoProduct[] = [];
  for (let page = 1; page <= 50; page++) {
    const j = await get("/public_api/products/", { page, limit: PRODUCT_PAGE });
    for (const p of j.results) {
      out.push({
        id: String(p.id), name: cleanName(p.name), price: Number(p.price ?? 0),
        type: String(p.type ?? "unique"), status: String(p.status ?? "active"), currency: String(p.currency ?? "BRL"),
      });
    }
    if (!j.next) break;
  }
  return out;
}

const STATUS: Record<string, SaleStatus> = {
  paid: "aprovada", waiting_payment: "pendente", refunded: "reembolsada",
  chargedback: "chargeback", canceled: "cancelada", refused: "recusada",
};

export function normalize(order: Record<string, unknown>, origin: "api" | "webhook"): NormalSale {
  const product = (order.product ?? {}) as Record<string, unknown>;
  const customer = (order.customer ?? {}) as Record<string, unknown>;
  // `amount` é o que o cliente pagou (já com juros de parcelamento) e é o que a
  // Cakto soma em gross_volume. `baseAmount` é o preço de tabela, antes do
  // desconto — usar ele como bruto inflava o faturamento.
  const amount = toCents(order.amount);
  const fee = toCents(order.fees);
  const raw = String(order.status ?? "");
  const divisao = repartir(order);
  return {
    platform: "cakto",
    orderId: String(order.id ?? ""),
    productExternalId: product.id ? String(product.id) : null,
    productName: cleanName(product.name),
    grossCents: amount, discountCents: toCents(order.discount), feeCents: fee,
    // O que cai para ele é a comissão de produtor; o resto da diferença é o
    // juro do parcelamento, que fica com a Cakto.
    partnerCents: divisao?.parceiros ?? 0,
    netCents: divisao?.dele ?? amount - fee,
    currency: String(order.currency ?? "BRL"),
    paymentMethod: order.paymentMethod ? String(order.paymentMethod) : null,
    installmentCount: Number(order.installments ?? 1) || 1,
    status: STATUS[raw] ?? "pendente", rawStatus: raw || null,
    createdAt: toIso(order.createdAt), paidAt: toIso(order.paidAt),
    refundedAt: toIso(order.refundedAt), chargebackAt: toIso(order.chargedbackAt), canceledAt: toIso(order.canceledAt),
    utm: {
      source: str(order.utm_source), medium: str(order.utm_medium), campaign: str(order.utm_campaign),
      term: str(order.utm_term), content: str(order.utm_content),
    },
    financingStatus: null,
    buyer: {
      name: cleanName(customer.name),
      email: normalizeEmail(customer.email),
      phone: normalizePhone(customer.phone),
      document: normalizeDocument(customer.docNumber),
    },
    // Cartão parcelado na Cakto é liquidado de uma vez: não vira cronograma.
    installments: [],
    origin,
  };
}

const str = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "null" ? s.slice(0, 200) : null; };

/**
 * Reparte a comissão do pedido entre ele e os parceiros.
 *
 * `producer` é ele; `coproducer` e `affiliate` são terceiros. A mentoria da
 * Cakto é 50% dele e 25% + 25% de dois coprodutores, então tratar o líquido
 * como "bruto menos taxa" contava dinheiro que nunca foi dele.
 */
function repartir(order: Record<string, unknown>): { dele: number; parceiros: number } | null {
  const linhas = order.commissions;
  if (!Array.isArray(linhas) || !linhas.length) return null;
  let dele = 0, parceiros = 0, achou = false;
  for (const c of linhas as Record<string, unknown>[]) {
    // A API e o webhook nomeiam o mesmo valor de formas diferentes:
    // `commissionValue` na API, `totalAmount` no webhook. Ler só um dos dois
    // fazia a venda entrar por webhook com líquido zero até a varredura da
    // API passar por cima — e ficar zerada para sempre quando o pedido era
    // antigo demais para a janela da reconciliação.
    const valor = toCents(c.commissionValue ?? c.totalAmount)
      + toCents(c.commissionAdditionalInstallmentInterest ?? c.additionalInstallmentInterest);
    if (String(c.type ?? "") === "producer") { dele += valor; achou = true; }
    else parceiros += valor;
  }
  return achou ? { dele, parceiros } : null;
}

/**
 * Página a página do histórico. `onPage` recebe cada lote já normalizado,
 * para gravar sem acumular 11 mil pedidos na memória do Worker.
 */
export async function eachOrderPage(
  onPage: (sales: NormalSale[], info: { page: number; count: number }) => Promise<void>,
  filtros: { product?: string; createdAt__gte?: string; paidAt__gte?: string; status?: string; currency?: string } = {},
) {
  for (let page = 1; page <= 200; page++) {
    const j = await get("/public_api/orders/", { page, limit: ORDER_PAGE, ordering: "createdAt", ...filtros });
    if (!j.results.length) break;
    await onPage(j.results.map((o) => normalize(o, "api")), { page, count: j.count });
    if (!j.next) break;
  }
}

/**
 * Assinatura do webhook: HMAC-SHA256 de "{timestamp}.{corpo cru}".
 * O corpo tem de ser o byte a byte recebido — reserializar invalida.
 */
export async function verifyWebhook(raw: string, signature: string | null, timestamp: string | null, secret: string) {
  if (!signature || !timestamp) return false;
  const esperado = signature.startsWith("v1=") ? signature.slice(3) : signature;
  if (!/^[a-f0-9]{64}$/i.test(esperado)) return false;
  // Janela de 5 minutos contra reenvio de entrega antiga.
  const idade = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(idade) || idade > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(esperado.match(/.{2}/g)!, (p) => parseInt(p, 16));
  return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(`${timestamp}.${raw}`));
}
