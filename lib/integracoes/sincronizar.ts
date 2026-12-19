// Orquestra a importação. Puxa só os produtos dentro do escopo aprovado, então
// não traz as 11.169 ordens da conta inteira — traz as ~1.400 que interessam.
import { env } from "cloudflare:workers";
import aprovado from "./classificacao.json";
import * as cakto from "./cakto";
import * as tmb from "./tmb";
import { IMPORT_LINES, classificadosNaMao, descartarRunVazia, emLotes, finishRun, loadProducts, recomputeBuyers, removerVendasForaDeEscopo, startRun, upsertProduct, upsertSale } from "./gravar";
import type { Line, NormalSale, Platform } from "./tipos";
import { guessLine, lineForPlatform } from "./tipos";
import { db } from "../d1";

type Aprovado = { aprovadoEm: string; produtos: { platform: Platform; externalId: string; name: string; line: Line; inBuyerBase: boolean }[] };
const APROVADO = aprovado as Aprovado;

/**
 * Catálogo das duas plataformas. Produto da lista aprovada recebe a linha
 * aprovada; produto que surgiu depois entra A_CLASSIFICAR e aparece na
 * pendência, nunca é importado às cegas.
 */
export async function syncProducts(by: string | null) {
  const run = await startRun("cakto", "products", by);
  let criados = 0, atualizados = 0, novos = 0;
  try {
    const mapa = new Map(APROVADO.produtos.map((p) => [`${p.platform}:${p.externalId}`, p]));
    const lotes: { platform: Platform; externalId: string; name: string; priceCents: number; kind?: string | null; status?: string | null }[] = [];

    for (const p of await cakto.listProducts()) {
      lotes.push({ platform: "cakto", externalId: p.id, name: p.name, priceCents: Math.round(p.price * 100), kind: p.type, status: p.status });
    }
    // A TMB só entra se o token estiver configurado.
    if ((env as unknown as Record<string, string | undefined>).TMB_TOKEN) {
      for (const p of await tmb.listProducts()) {
        lotes.push({ platform: "tmb", externalId: p.id, name: p.name, priceCents: Math.round(p.price * 100), kind: "mentoria", status: p.active ? "active" : "inactive" });
      }
    }

    const conhecidos = await loadProducts();
    // Classificação feita na tela de Administração vence o JSON: sem isto, a
    // próxima sincronização desfazia a escolha do dono sem avisar ninguém.
    const naMao = await classificadosNaMao();
    /* OFERTA DE TICKET ALTO É PROMOVIDA SOZINHA.
       O importador só pede os pedidos de produto que está numa linha
       aprovada. Então produto que nasceu fora dela — porque surgiu depois do
       JSON de classificação, ou porque caiu em "OUTROS" — tem a venda
       invisível para o CRM: ninguém nem sabe que ela existe. Em 26/11 isso
       escondeu R$ 3.719,19 ("FE Acompanhamento Individual - AdsBorba",
       primeira venda do produto), do MESMO comprador que levou uma Mentoria
       LTA de R$ 2.100 na TMB cinco minutos antes.
       Acima do teto do low ticket desta conta (R$ 1.000, contra um low ticket
       que vai até R$ 345), o catálogo decide: é mentoria.

       São duas regras, e elas respondem a perguntas diferentes:

       - AQUI, no catálogo, a promoção é só pelo PREÇO de tabela, e só para
         produto cujo NOME não diz de quem ele é. É a regra preventiva: a
         oferta nova entra no escopo antes da primeira venda.
       - na VENDA (`upsertSale`, em `gravar.ts`), vale o ticket PAGO: dinheiro
         acima do teto entra mesmo que o produto esteja fora do escopo. É a
         regra que não deixa passar dinheiro.

       Nenhuma das duas atropela decisão de GENTE na tela de Administração
       (`classified_by` = `manual:`) — ali alguém olhou o produto, com venda e
       tudo, e disse que não é deste CRM. */
    const promovidos: string[] = [];
    for (const p of lotes) {
      const chave = `${p.platform}:${p.externalId}`;
      const ap = mapa.get(chave);
      const existia = conhecidos.has(chave);
      if (!existia && !ap) novos++;
      const porPreco = lineForPlatform(p.platform, p.name, p.priceCents);
      const atual = conhecidos.get(chave)?.line;
      const manual = naMao.has(chave);
      const foraDoEscopo = !atual || !IMPORT_LINES.includes(atual);
      /* A promoção do CATÁLOGO é só pelo PREÇO, e só quando o nome não sabe de
         quem é o produto. Promover pelo nome também seria desfazer o JSON sem
         venda nenhuma na mesa: na primeira rodada assim entraram 23 pedidos
         recusados e duas vendas de novembro de 2025 de "Ascensão Mentoria",
         que está em OUTROS de propósito. Produto que o nome reconhece e o JSON
         pôs fora fica fora — até vender acima do teto, e aí quem o traz é a
         regra da VENDA, em `gravar.ts`, que é a que lida com dinheiro de
         verdade. */
      const soPeloPreco = guessLine(p.name) === "A_CLASSIFICAR" && p.priceCents >= 100_000;
      const promover = !manual && foraDoEscopo && soPeloPreco && porPreco === "MENTORIA";
      if (promover) promovidos.push(`${chave} ${p.name} (${(p.priceCents / 100).toFixed(2)})`);
      await upsertProduct({
        ...p, line: promover ? "MENTORIA" : (ap?.line ?? porPreco),
        inBuyerBase: ap?.inBuyerBase ?? false,
        aplicarLinha: (!!ap && !manual) || promover,
      });
      if (existia) atualizados++; else criados++;
    }
    for (const q of promovidos) console.log(`[produtos] ${q} promovido a MENTORIA pelo preço`);
    // Reclassificar um produto para fora do escopo tem de apagar as vendas dele.
    const limpeza = await removerVendasForaDeEscopo();
    await finishRun(run, { created: criados, updated: atualizados, skipped: novos });
    return { criados, atualizados, novosAClassificar: novos, total: lotes.length, vendasRemovidas: limpeza.vendas, promovidos };
  } catch (e) {
    await finishRun(run, { created: criados, updated: atualizados, skipped: 0, error: msg(e) });
    throw e;
  }
}

/** Produtos no escopo, por plataforma. A importação só olha para esses. */
async function inScope(platform: Platform) {
  const { results } = await db().prepare(
    `SELECT external_id, name, line FROM products WHERE platform = ? AND line IN (${IMPORT_LINES.map(() => "?").join(",")})`,
  ).bind(platform, ...IMPORT_LINES).all<{ external_id: string; name: string; line: Line }>();
  return results;
}

/** `unchanged`: passou pelo upsert e o banco já estava igual, então não gravou. */
export type ImportTotals = { created: number; updated: number; skipped: number; unchanged: number; pages: number };

/**
 * Só os pedidos mais recentes da TMB (primeira página).
 *
 * Paliativo enquanto o webhook deles não está cadastrado: roda de dois em dois
 * minutos e custa uma chamada. Sem isso, uma venda espera até 15 minutos para
 * aparecer — e, com coprodução, a API nem mostra (ver docs/tmb-coproducao.md).
 */
export async function importTmbRecentes(by: string | null): Promise<ImportTotals> {
  const run = await startRun("tmb", "recentes", by);
  const t: ImportTotals = { created: 0, updated: 0, skipped: 0, unchanged: 0, pages: 0 };
  try {
    const catalogo = await loadProducts();
    const tocados = new Set<string>();
    await tmb.primeiraPagina(async (sales) => {
      t.pages++;
      for (const s of sales) {
        const r = await upsertSale(s, catalogo);
        if (!r.saved) { t.skipped++; continue; }
        if (r.created) t.created++; else if (r.changed) t.updated++; else t.unchanged++;
        if (r.buyerId) tocados.add(r.buyerId);
      }
    });
    if (tocados.size) await recomputeBuyers([...tocados]);
    await finishRun(run, t);
    // Sondagem silenciosa não vira linha de log.
    await descartarRunVazia(run);
    return t;
  } catch (e) {
    await finishRun(run, { ...t, error: msg(e) });
    throw e;
  }
}

/**
 * Cakto: um passe por produto no escopo, usando o filtro `product` da API.
 * `desde` liga a reconciliação (só o que mudou nos últimos dias).
 *
 * Depois dos produtos vem um passe por **dólar**, sem filtro de produto. Sem
 * ele a venda em dólar é invisível para a API: `/orders/` devolve só `BRL`
 * quando ninguém pede moeda, e foi assim que uma Mentoria de US$ 1.079,24
 * paga em 12/11 ficou fora do CRM — o webhook dela não chegou e a varredura
 * nunca ia encontrá-la. Um passe só resolve: a conta inteira tem 9 pedidos em
 * dólar, e quem está fora do escopo o `upsertSale` descarta.
 */
export async function importCakto(by: string | null, desde?: string): Promise<ImportTotals> {
  const run = await startRun("cakto", desde ? "reconcile" : "full", by);
  const t: ImportTotals = { created: 0, updated: 0, skipped: 0, unchanged: 0, pages: 0 };
  try {
    const catalogo = await loadProducts();
    const tocados = new Set<string>();
    const gravar = async (sales: NormalSale[]) => {
      t.pages++;
      for (const s of sales) {
        const r = await upsertSale(s, catalogo);
        if (!r.saved) { t.skipped++; continue; }
        if (r.created) t.created++; else if (r.changed) t.updated++; else t.unchanged++;
        if (r.buyerId) tocados.add(r.buyerId);
      }
    };
    const janela = desde ? { createdAt__gte: desde } : {};
    for (const prod of await inScope("cakto")) {
      await cakto.eachOrderPage(gravar, { product: prod.external_id, ...janela });
    }
    await cakto.eachOrderPage(gravar, { currency: "USD", ...janela });
    // Quem foi PAGO agora, mesmo tendo nascido fora da janela. Em 19/11 havia
    // 69 pedidos agendados na conta (R$ 6.000,00): o dia em que um deles for
    // cobrado, a data de criação já estará velha e a varredura por criação não
    // o veria — só o webhook, e webhook perdido é venda perdida. Uma chamada
    // por moeda fecha isso.
    if (desde) {
      await cakto.eachOrderPage(gravar, { paidAt__gte: desde });
      await cakto.eachOrderPage(gravar, { paidAt__gte: desde, currency: "USD" });
    }
    await recomputeBuyers(desde ? [...tocados] : undefined);
    await finishRun(run, t);
    return t;
  } catch (e) {
    await finishRun(run, { ...t, error: msg(e) });
    throw e;
  }
}

/**
 * Reembolso e chargeback de venda ANTIGA.
 *
 * A reconciliação filtra por data de criação, então uma venda de setembro que
 * virou chargeback hoje nunca é revisitada: ela continua "aprovada" no CRM
 * para sempre. Em 19/11 eram três assim — duas de 06/11 e uma de 08/11, R$
 * 595,68 contados como faturamento que já tinha voltado.
 *
 * Aqui a busca é pelo **status**, não pela data: a API lista o que está
 * estornado, cancelado ou em disputa, e o upsert corrige quem estiver
 * desatualizado. Quem já está certo no banco não é reescrito (o upsert compara
 * campo a campo), então a rodada custa leitura e quase nenhuma escrita.
 */
const STATUS_DE_VOLTA = "refunded,chargedback,canceled,refund_requested,in_protest,prechargeback,MED";

export async function reconciliarEstornos(by: string | null, dias = 90): Promise<ImportTotals> {
  const run = await startRun("cakto", "estornos", by);
  const t: ImportTotals = { created: 0, updated: 0, skipped: 0, unchanged: 0, pages: 0 };
  try {
    const catalogo = await loadProducts();
    const tocados = new Set<string>();
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();

    // Noventa dias de estorno são uns dois mil pedidos, e quase todos já estão
    // certos aqui. Gravar os dois mil para corrigir três é o tipo de rodada que
    // estourou a cota do D1 em 19/11; então primeiro lê o status que o banco
    // tem (em lote, por causa do teto de variáveis por statement) e só escreve
    // quem divergir ou faltar.
    const candidatos: NormalSale[] = [];
    const juntar = async (sales: NormalSale[]) => { t.pages++; candidatos.push(...sales); };
    await cakto.eachOrderPage(juntar, { status: STATUS_DE_VOLTA, createdAt__gte: desde });
    await cakto.eachOrderPage(juntar, { status: STATUS_DE_VOLTA, createdAt__gte: desde, currency: "USD" });

    const atual = new Map<string, string>();
    for (const lote of emLotes(candidatos.map((s) => s.orderId))) {
      const { results } = await db().prepare(
        `SELECT order_id, status FROM sales WHERE platform = 'cakto' AND order_id IN (${lote.map(() => "?").join(",")})`,
      ).bind(...lote).all<{ order_id: string; status: string }>();
      for (const r of results) atual.set(r.order_id, r.status);
    }

    for (const s of candidatos) {
      // Ausente aqui é venda que nunca entrou (pode estar fora do escopo, e aí
      // o upsert descarta). Presente com o mesmo status não precisa de nada.
      if (atual.get(s.orderId) === s.status) { t.skipped++; continue; }
      const r = await upsertSale(s, catalogo);
      if (!r.saved) { t.skipped++; continue; }
      if (r.created) t.created++; else if (r.changed) t.updated++; else t.unchanged++;
      if (r.buyerId) tocados.add(r.buyerId);
    }
    await recomputeBuyers([...tocados]);
    await finishRun(run, t);
    return t;
  } catch (e) {
    await finishRun(run, { ...t, error: msg(e) });
    throw e;
  }
}

/** TMB: 90 pedidos, uma página de 100 resolve. */
export async function importTmb(by: string | null, desde?: string): Promise<ImportTotals> {
  const run = await startRun("tmb", desde ? "reconcile" : "full", by);
  const t: ImportTotals = { created: 0, updated: 0, skipped: 0, unchanged: 0, pages: 0 };
  try {
    const catalogo = await loadProducts();
    const tocados = new Set<string>();
    await tmb.eachOrderPage(async (sales) => {
      t.pages++;
      for (const s of sales) {
        const r = await upsertSale(s, catalogo);
        if (!r.saved) { t.skipped++; continue; }
        if (r.created) t.created++; else if (r.changed) t.updated++; else t.unchanged++;
        if (r.buyerId) tocados.add(r.buyerId);
      }
    }, desde ? { data_inicio: desde.slice(0, 10) } : {});
    await recomputeBuyers(desde ? [...tocados] : undefined);
    await finishRun(run, t);
    return t;
  } catch (e) {
    await finishRun(run, { ...t, error: msg(e) });
    throw e;
  }
}

/** Reconciliação diária: os últimos 7 dias, para cobrir webhook perdido. */
export async function reconcile(by: string | null, dias = 7) {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  const out: Record<string, ImportTotals | { erro: string }> = {};
  try { out.cakto = await importCakto(by, desde); } catch (e) { out.cakto = { erro: msg(e) }; }
  if ((env as unknown as Record<string, string | undefined>).TMB_TOKEN) {
    try { out.tmb = await importTmb(by, desde); } catch (e) { out.tmb = { erro: msg(e) }; }
  }
  return out;
}

/** Uma venda avulsa (webhook). Recalcula só o comprador afetado. */
export async function saveOne(sale: NormalSale) {
  const catalogo = await loadProducts();
  const r = await upsertSale(sale, catalogo);
  if (r.saved && r.buyerId) await recomputeBuyers([r.buyerId]);
  return r;
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : "Erro inesperado.").slice(0, 400);
