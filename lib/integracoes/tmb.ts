// Cliente da API da TMB (Tem Mais no Boleto) + webhooks de Vendas e Financeiro.
// A API de leitura não devolve o cronograma de parcelas: só o webhook Financeiro
// confirma parcela a parcela. Até chegar, as parcelas ficam marcadas estimadas.
import { env } from "cloudflare:workers";
import { cleanName, normalizeDocument, normalizeEmail, normalizePhone, toCents, toIso, type NormalInstallment, type NormalSale } from "./tipos";

const BASE = "https://api.tmbeducacao.com.br";
const PAGE = 100;   // teto real do pageSize (o default é 7)

function tk() {
  const t = (env as unknown as Record<string, string | undefined>).TMB_TOKEN;
  if (!t) throw new Error("Configure TMB_TOKEN no .dev.vars (Portal do Produtor > Produtos > TMB API).");
  return t;
}

/**
 * Data da TMB, no fuso certo.
 *
 * A API é inconsistente de um campo para o outro: `criado_em` vem com o
 * deslocamento colado ("2026-11-18T19:17:43.564534-03:00") e `data_efetivado`
 * vem **sem nenhum** ("2026-11-18T19:19:30.788894"). Pelo padrão do
 * JavaScript, data-e-hora sem deslocamento é lida no fuso da máquina — e a
 * máquina aqui é um Worker da Cloudflare, que roda em UTC.
 *
 * O efeito: a hora do pagamento entrava no banco **três horas adiantada para
 * trás**, isto é, cada venda da TMB ficava carimbada 3h antes de acontecer. Dá
 * para ver no banco sem nenhuma conta: `paid_at` saía ANTES de `created_at`,
 * que é impossível. E qualquer medição de "quanto tempo a venda demorou para
 * aparecer" herdava esse erro inteiro.
 *
 * As duas horas que a TMB escreve são de Brasília. Então: tem deslocamento,
 * respeita; não tem, assume -03:00.
 */
export function dataDaTmb(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  // Já diz o fuso (Z, +hh:mm ou -hh:mm no fim)? Então `toIso` resolve.
  if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(s)) return toIso(s);
  // Data e hora sem fuso: é hora de Brasília, e é isso que falta dizer.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const t = new Date(`${s.replace(" ", "T")}-03:00`);
    return Number.isFinite(t.getTime()) ? t.toISOString() : null;
  }
  return toIso(s);
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Espera entre páginas. A API da TMB corta com 429 quando se pede em sequência. */
export const PAUSA_ENTRE_PAGINAS = 1_500;

/**
 * Chamada à TMB com paciência.
 *
 * A API devolve 429 com facilidade — aconteceu hoje na reconciliação e numa
 * sondagem manual com chamadas espaçadas em segundos. Sem recuar, a varredura
 * morre no meio e a janela fica pela metade sem ninguém perceber. São três
 * tentativas, dobrando a espera; `Retry-After` manda quando vem.
 */
async function get(path: string, query: Record<string, string | number | undefined> = {}, tentativa = 1): Promise<unknown> {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  const r = await fetch(url, { headers: { Authorization: `Bearer ${tk()}`, Accept: "application/json" } });
  if (r.status === 401) throw new Error("TMB recusou o token. Gere outro no Portal do Produtor.");
  if (r.status === 429 && tentativa <= 3) {
    const pedido = Number(r.headers.get("retry-after"));
    const espera = Number.isFinite(pedido) && pedido > 0 ? pedido * 1000 : 2_000 * 2 ** (tentativa - 1);
    await dormir(Math.min(espera, 15_000));
    return get(path, query, tentativa + 1);
  }
  if (!r.ok) throw new Error(`TMB ${path} devolveu ${r.status}.`);
  return r.json();
}

export type TmbProduct = { id: string; name: string; price: number; active: boolean };

export async function listProducts(): Promise<TmbProduct[]> {
  const j = (await get("/api/produtos")) as Record<string, unknown>[];
  return (Array.isArray(j) ? j : []).map((p) => ({
    id: String(p.produto_id), name: cleanName(p.produto_nome),
    price: toCents(p.valor_total) / 100,   // chega como "R$ 12.000,00"
    active: !!p.ativo,
  }));
}

/** Pedido efetivado -> aprovada; cancelado -> cancelada. */
function status(raw: string): NormalSale["status"] {
  const s = raw.toLowerCase();
  if (s.startsWith("efetiv")) return "aprovada";
  if (s.startsWith("cancel")) return "cancelada";
  if (s.startsWith("estorn") || s.startsWith("reembols")) return "reembolsada";
  return "pendente";
}

/**
 * Cronograma derivado do pedido: entrada + N parcelas no melhor dia de pagamento.
 * `estimated: true` deixa explícito que não veio confirmado da TMB — o webhook
 * Financeiro sobrescreve cada parcela quando ela é paga de verdade.
 */
function derivedInstallments(o: Record<string, unknown>): NormalInstallment[] {
  // `parcelas` conta as prestacoes DEPOIS da entrada: o cronograma tem N+1
  // pagamentos. Conferido na API: 80,57 + 11 x 338,13 = 3.800,00 = valor_total.
  const n = Number(o.parcelas ?? 0) || 0;
  if (n <= 0) return [];
  const entrada = toCents(o.valor_entrada);
  const parcela = toCents(o.valor_parcela);
  const dia = Math.min(Math.max(Number(o.melhor_dia_pagamento ?? 10) || 10, 1), 28);
  const base = dataDaTmb(o.data_efetivado) ?? dataDaTmb(o.criado_em);
  const inicio = base ? new Date(base) : new Date();
  const fin = String(o.status_financeiro ?? "");
  const atrasa = /inadimpl/i.test(fin);
  const semFinanciamento = /sem financiamento/i.test(fin);

  const out: NormalInstallment[] = [];
  // Entrada: vence e e paga na efetivacao do pedido.
  if (entrada > 0) {
    out.push({
      number: 1, amountCents: entrada, dueAt: inicio.toISOString(),
      paidAt: semFinanciamento ? null : inicio.toISOString(),
      status: semFinanciamento ? "aberta" : "paga", estimated: true,
    });
  }
  for (let i = 1; i <= n; i++) {
    const venc = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + i, dia, 3));
    const passou = venc.getTime() < Date.now();
    // Vencida com o pedido adimplente: considera paga na data do vencimento.
    // E inferencia do status_financeiro da TMB, nao confirmacao; fica marcada
    // como estimada e o Webhook Financeiro sobrescreve com o dado real.
    const paga = passou && !semFinanciamento && !atrasa;
    out.push({
      number: out.length + 1, amountCents: parcela,
      dueAt: venc.toISOString(), paidAt: paga ? venc.toISOString() : null,
      status: semFinanciamento ? "aberta" : paga ? "paga" : passou ? "atrasada" : "aberta",
      estimated: true,
    });
  }
  return out;
}

export function normalize(o: Record<string, unknown>, origin: "api" | "webhook"): NormalSale {
  const bruto = toCents(o.valor_total ?? o.valor_principal);
  /* `taxa_administracao` NÃO sai do repasse do produtor.
     O CRM descontava esses 5% e estava errado — eram R$ 21.521,09 somem do
     histórico inteiro. Três coisas mostram que o ticket já é o valor dele:
     o portal da TMB exibe "Ticket R$ 4.500,00" e nenhuma linha de taxa; a
     própria API manda `valor_parcela` igual a ticket ÷ (parcelas + 1), sem
     desconto nenhum (375,00 e não 356,25); e o campo vem com o mesmo `5` em
     110 de 110 pedidos, o que é cara de parâmetro do plano "Parcelamento
     Acessível", não de taxa por venda. O que a TMB fica é o ágio do
     parcelamento, que ela cobra do CLIENTE e nunca aparece nesta API: no
     pedido 2390475 o cliente paga 12 x R$ 465,40 por um ticket de R$ 4.500.
     Confirmado pelo Gui em 25/11: "são R$ 70.000,00 na TMB, correto". */
  const taxa = 0;
  const raw = String(o.status_pedido ?? "");
  return {
    platform: "tmb",
    orderId: String(o.pedido_id ?? ""),
    productExternalId: o.produto_id != null ? String(o.produto_id) : null,
    productName: cleanName(o.lancamento ?? o.produto),
    grossCents: bruto, discountCents: 0, feeCents: taxa,
    // A API da TMB não expõe divisão de coprodução: tudo é dele.
    partnerCents: 0, netCents: bruto - taxa,
    currency: "BRL",
    paymentMethod: "boleto_parcelado",
    installmentCount: Number(o.parcelas ?? 1) || 1,
    status: status(raw), rawStatus: raw || null,
    createdAt: dataDaTmb(o.criado_em), paidAt: dataDaTmb(o.data_efetivado),
    refundedAt: null, chargebackAt: null,
    canceledAt: status(raw) === "cancelada" ? dataDaTmb(o.criado_em) : null,
    utm: {
      source: s(o.utm_source ?? o.utm_last_source), medium: s(o.utm_medium ?? o.utm_last_medium),
      campaign: s(o.utm_campaign ?? o.utm_last_campaign), term: null, content: s(o.utm_content ?? o.utm_last_content),
    },
    financingStatus: s(o.status_financeiro),
    buyer: {
      name: cleanName(o.cliente ?? o.cliente_nome),
      email: normalizeEmail(o.email ?? o.cliente_email),
      phone: normalizePhone(o.telefone),
      document: normalizeDocument(o.documento ?? o.cliente_documento),
    },
    installments: status(raw) === "aprovada" ? derivedInstallments(o) : [],
    origin,
  };
}

const s = (v: unknown) => { const t = String(v ?? "").trim(); return t && t !== "null" ? t.slice(0, 200) : null; };

/** Histórico inteiro. 90 pedidos hoje; pageSize 100 resolve em 1 chamada. */
export async function eachOrderPage(
  onPage: (sales: NormalSale[], info: { page: number; count: number }) => Promise<void>,
  filtros: { data_inicio?: string; data_final?: string } = {},
  apenasPrimeira = false,
  tamanho = PAGE,
) {
  for (let page = 1; page <= 200; page++) {
    const j = (await get("/api/pedidos", { pageNumber: page, pageSize: tamanho, ...filtros })) as {
      data?: Record<string, unknown>[]; totalRecords?: number; totalPages?: number;
    };
    const data = j.data ?? [];
    if (!data.length) break;
    await onPage(data.map((o) => normalize(o, "api")), { page, count: j.totalRecords ?? data.length });
    if (page >= (j.totalPages ?? 1)) break;
    if (apenasPrimeira) break;
    await dormir(PAUSA_ENTRE_PAGINAS);
  }
}

/**
 * Os pedidos mais recentes da TMB, poucos de cada vez (a API ordena do mais
 * novo para o mais antigo, então o que é novo está no topo).
 *
 * **O tamanho da página é o que faz esta função custar caro ou barato.** Ela
 * pedia os 100 do teto, e cada pedido devolvido vira um SELECT mais um upsert
 * no D1 — 200 consultas por rodada, só para descobrir se entrou uma venda. Em
 * 20/11, rodando a cada minuto, isso somou com o resto e a Cloudflare passou a
 * responder "Your account is generating too much load on D1 DBs": o CRM caiu
 * para todo mundo, por volta das 22:50 de Brasília.
 *
 * Dez já são folga larga para um minuto. O que escapar de uma rajada maior é
 * pego pela busca rápida de 15 minutos, que varre as últimas 48 horas, e pela
 * reconciliação diária — e, quando o webhook da TMB estiver cadastrado, esta
 * sondagem vira rede de segurança em vez de caminho principal.
 */
const SONDAGEM = 10;

export async function primeiraPagina(onPage: Parameters<typeof eachOrderPage>[0], tamanho = SONDAGEM) {
  return eachOrderPage(onPage, {}, true, tamanho);
}

/** Mapa de status de parcela do webhook Financeiro. */
export function installmentStatus(raw: string): NormalInstallment["status"] {
  const v = String(raw ?? "").toLowerCase();
  if (v.includes("recebido")) return "paga";
  if (v.includes("vencido")) return "atrasada";
  if (v.includes("estorn")) return "estornada";
  if (v.includes("deleted")) return "cancelada";
  return "aberta";
}

/**
 * A TMB não assina o corpo: a autenticação é um header que nós definimos no
 * painel dela. Então o segredo é comparado em tempo constante e nada mais.
 */
export function verifyWebhook(request: Request): boolean {
  const esperado = (env as unknown as Record<string, string | undefined>).TMB_WEBHOOK_TOKEN;
  if (!esperado) return false;
  const recebido = request.headers.get("x-nexo-tmb-token") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (recebido.length !== esperado.length) return false;
  let diff = 0;
  for (let i = 0; i < esperado.length; i++) diff |= recebido.charCodeAt(i) ^ esperado.charCodeAt(i);
  return diff === 0;
}
