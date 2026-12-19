// Consulta da base de compradores. Tudo em SQL: a tela pagina sobre centenas
// de registros sem passar pelo documento JSON do CRM.
import { BUYER_BASE_LINES } from "@/lib/integracoes/gravar";
import type { Line } from "@/lib/integracoes/tipos";
import { db } from "./d1";

export type Filtro = {
  busca?: string;
  linhas?: Line[];
  plataformas?: string[];
  de?: string; ate?: string;
  comprou?: Line;          // comprou esta linha
  naoComprou?: Line;       // e não comprou esta
  status?: "ativo" | "reembolsou" | "chargeback" | "todos";
  ordenar?: "ltv" | "ultima" | "primeira" | "nome";
  pagina?: number; porPagina?: number;
};

const LINHA_OK = (l: unknown): l is Line =>
  typeof l === "string" && ["MENTORIA", "LTA", "LTG", "RATO_ADS", "ADS_BORBA", "PERSONA_ADS_BORBA", "OUTROS", "A_CLASSIFICAR"].includes(l);

/**
 * Monta o WHERE. Só venda aprovada conta para pertencer à base — pedido
 * pendente ou recusado não faz de ninguém comprador.
 */
function condicoes(f: Filtro) {
  const where: string[] = [];
  const bind: unknown[] = [];

  // A base é sempre restrita às linhas aprovadas para Compradores.
  const linhasBase = (f.linhas?.filter(LINHA_OK).length ? f.linhas.filter(LINHA_OK) : BUYER_BASE_LINES) as Line[];
  where.push(`EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada'
              AND s.line IN (${linhasBase.map(() => "?").join(",")}))`);
  bind.push(...linhasBase);

  if (f.plataformas?.length) {
    where.push(`EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada'
                AND s.platform IN (${f.plataformas.map(() => "?").join(",")}))`);
    bind.push(...f.plataformas);
  }
  if (f.de) { where.push("b.last_purchase_at >= ?"); bind.push(f.de); }
  if (f.ate) { where.push("b.first_purchase_at <= ?"); bind.push(f.ate); }

  if (f.comprou && LINHA_OK(f.comprou)) {
    where.push("EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada' AND s.line = ?)");
    bind.push(f.comprou);
  }
  if (f.naoComprou && LINHA_OK(f.naoComprou)) {
    where.push("NOT EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada' AND s.line = ?)");
    bind.push(f.naoComprou);
  }
  if (f.status && f.status !== "todos") { where.push("b.status = ?"); bind.push(f.status); }

  if (f.busca) {
    const q = `%${String(f.busca).trim().toLowerCase().slice(0, 80)}%`;
    where.push("(LOWER(b.name) LIKE ? OR LOWER(b.email) LIKE ? OR b.phone LIKE ? OR b.document LIKE ?)");
    bind.push(q, q, q, q);
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", bind };
}

const ORDEM: Record<string, string> = {
  ltv: "b.lifetime_cents DESC", ultima: "b.last_purchase_at DESC",
  primeira: "b.first_purchase_at DESC", nome: "b.name COLLATE NOCASE",
};

export async function listar(f: Filtro, comValores = true) {
  const { sql, bind } = condicoes(f);
  const porPagina = Math.min(Math.max(Number(f.porPagina ?? 50), 1), 200);
  const pagina = Math.max(Number(f.pagina ?? 1), 1);
  // Sem permissão de financeiro, o dinheiro não sai do banco: a coluna vem nula
  // da própria consulta, e não escondida na tela. Esconder na tela deixa o valor
  // viajando no JSON para quem abrir o inspetor.
  const dinheiro = (coluna: string, apelido: string) => (comValores ? `${coluna} AS ${apelido}` : `NULL AS ${apelido}`);
  // Ordenar por LTV entrega o ranking de valor mesmo com a coluna vindo nula.
  const ordenarPor = !comValores && (f.ordenar ?? "ltv") === "ltv" ? "ultima" : f.ordenar;
  const ordem = ORDEM[ordenarPor ?? "ltv"] ?? ORDEM.ltv;
  const total = await db().prepare(`SELECT COUNT(*) AS n FROM buyers b ${sql}`).bind(...bind).first<{ n: number }>();

  const { results } = await db().prepare(
    `SELECT b.id, b.name, b.email, b.phone, b.document, b.first_purchase_at, b.last_purchase_at,
            ${dinheiro('b.lifetime_cents','lifetime_cents')}, b.purchase_count, b.status, b.first_utm_source, b.first_utm_campaign,
            b.moved_to_pipeline_at,
            (SELECT GROUP_CONCAT(DISTINCT s.product_name) FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada') AS produtos,
            (SELECT GROUP_CONCAT(DISTINCT s.line) FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada') AS linhas,
            (SELECT GROUP_CONCAT(DISTINCT s.platform) FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada') AS plataformas
     FROM buyers b ${sql} ORDER BY ${ordem} LIMIT ? OFFSET ?`,
  ).bind(...bind, porPagina, (pagina - 1) * porPagina).all();

  return {
    total: total?.n ?? 0, pagina, porPagina,
    compradores: results.map((r) => ({
      ...r,
      produtos: String(r.produtos ?? "").split(",").filter(Boolean),
      linhas: String(r.linhas ?? "").split(",").filter(Boolean),
      plataformas: String(r.plataformas ?? "").split(",").filter(Boolean),
    })),
  };
}

/** Cabeçalho da tela: contagem por linha e LTV total da base. */
export async function resumo(comValores = true) {
  const base = BUYER_BASE_LINES;
  const porLinha = await db().prepare(
    `SELECT s.line, COUNT(DISTINCT s.buyer_id) AS compradores, COUNT(*) AS vendas, ${comValores ? 'SUM(s.gross_cents)' : 'NULL'} AS bruto
     FROM sales s WHERE s.status = 'aprovada' AND s.line IN (${base.map(() => "?").join(",")})
     GROUP BY s.line ORDER BY compradores DESC`,
  ).bind(...base).all();

  const totais = await db().prepare(
    `SELECT COUNT(*) AS compradores, ${comValores ? 'SUM(lifetime_cents)' : 'NULL'} AS ltv,
            SUM(CASE WHEN status = 'reembolsou' THEN 1 ELSE 0 END) AS reembolsaram,
            SUM(CASE WHEN status = 'chargeback' THEN 1 ELSE 0 END) AS chargebacks,
            SUM(CASE WHEN purchase_count > 1 THEN 1 ELSE 0 END) AS recorrentes
     FROM buyers b WHERE EXISTS (SELECT 1 FROM sales s WHERE s.buyer_id = b.id AND s.status = 'aprovada'
       AND s.line IN (${base.map(() => "?").join(",")}))`,
  ).bind(...base).first();

  return { porLinha: porLinha.results, totais };
}

/** Compras de um comprador, para o detalhe e para o card do lead. */
export async function compras(buyerId: string, comValores = true) {
  const { results } = await db().prepare(
    `SELECT platform, order_id, product_name, line, ${comValores ? 'gross_cents, net_cents, original_gross_cents, fx_rate, fx_date' : 'NULL AS gross_cents, NULL AS net_cents, NULL AS original_gross_cents, NULL AS fx_rate, NULL AS fx_date'}, status, raw_status,
            original_currency, payment_method, installments, paid_at, created_at, refunded_at, financing_status
     FROM sales WHERE buyer_id = ? ORDER BY COALESCE(paid_at, created_at) DESC`,
  ).bind(buyerId).all();
  return results;
}

/** CSV com fórmula neutralizada, no mesmo critério do resto do CRM. */
export function toCsv(rows: Record<string, unknown>[], colunas: { chave: string; titulo: string }[]) {
  const escapar = (v: unknown) => {
    let s = v == null ? "" : Array.isArray(v) ? v.join(" | ") : String(v);
    // = + - @ no início viram fórmula no Excel.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const linhas = [colunas.map((c) => escapar(c.titulo)).join(",")];
  for (const r of rows) linhas.push(colunas.map((c) => escapar(r[c.chave])).join(","));
  return `﻿${linhas.join("\r\n")}\r\n`;   // BOM para o Excel abrir em UTF-8
}
