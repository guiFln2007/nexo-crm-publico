// Importação por planilha, para plataforma sem API de leitura (Zuptos hoje, e
// a TMB como ponte se o token cair). Sempre em dois passos: o servidor devolve
// uma prévia com o que entenderia, e só grava quando o mapeamento é confirmado.
import { cleanName, normalizeDocument, normalizeEmail, normalizePhone, toCents, toIso, type NormalSale, type Platform, type SaleStatus } from "./tipos";

/** Parser de CSV com aspas, vírgula dentro de campo e quebra de linha. */
export function parseCsv(texto: string): string[][] {
  const limpo = texto.replace(/^﻿/, "");
  // Separador: o que aparecer mais na primeira linha vence (pt-BR usa ';').
  const cabecalho = limpo.slice(0, limpo.indexOf("\n") + 1 || limpo.length);
  const sep = (cabecalho.split(";").length > cabecalho.split(",").length) ? ";" : ",";

  const linhas: string[][] = [];
  let campo = "", linha: string[] = [], aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const c = limpo[i];
    if (aspas) {
      if (c === '"') { if (limpo[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
      else campo += c;
      continue;
    }
    if (c === '"') { aspas = true; continue; }
    if (c === sep) { linha.push(campo); campo = ""; continue; }
    if (c === "\n") { linha.push(campo); linhas.push(linha); linha = []; campo = ""; continue; }
    if (c === "\r") continue;
    campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some((v) => v.trim() !== ""));
}

/** Campos que a importação sabe preencher. */
export const CAMPOS = [
  { id: "orderId", rotulo: "ID do pedido", obrigatorio: true },
  { id: "productName", rotulo: "Produto", obrigatorio: true },
  { id: "gross", rotulo: "Valor bruto", obrigatorio: true },
  { id: "status", rotulo: "Status", obrigatorio: false },
  { id: "paidAt", rotulo: "Data do pagamento", obrigatorio: false },
  { id: "createdAt", rotulo: "Data do pedido", obrigatorio: false },
  { id: "fee", rotulo: "Taxa", obrigatorio: false },
  { id: "paymentMethod", rotulo: "Forma de pagamento", obrigatorio: false },
  { id: "installments", rotulo: "Parcelas", obrigatorio: false },
  { id: "buyerName", rotulo: "Nome do comprador", obrigatorio: false },
  { id: "buyerEmail", rotulo: "E-mail", obrigatorio: false },
  { id: "buyerPhone", rotulo: "Telefone", obrigatorio: false },
  { id: "buyerDocument", rotulo: "CPF/CNPJ", obrigatorio: false },
  { id: "utmSource", rotulo: "Origem (utm_source)", obrigatorio: false },
  { id: "utmCampaign", rotulo: "Campanha (utm_campaign)", obrigatorio: false },
  { id: "productExternalId", rotulo: "ID do produto", obrigatorio: false },
] as const;

export type Campo = typeof CAMPOS[number]["id"];
export type Mapeamento = Partial<Record<Campo, number>>;

// Palpite por nome de coluna: cobre os cabeçalhos comuns em pt e en.
const PISTAS: Record<Campo, RegExp> = {
  orderId: /^(id|pedido|pedido_?id|order_?id|transa|c[óo]digo|refer)/i,
  productName: /produto|product|oferta|offer|item/i,
  gross: /valor.*(total|bruto|venda)|^valor$|^total$|amount|gross|pre[çc]o/i,
  status: /status|situa[çc]|estado/i,
  paidAt: /pag(o|amento)|paid|aprova|efetiv|confirma/i,
  createdAt: /cria|data(?!.*pag)|criado|order_?date|compra/i,
  fee: /taxa|fee|comiss/i,
  paymentMethod: /forma|m[ée]todo|pagamento|payment|method/i,
  installments: /parcel|installment|vezes/i,
  buyerName: /(nome|name|cliente|customer|comprador)(?!.*produto)/i,
  buyerEmail: /e-?mail/i,
  buyerPhone: /tel|phone|celular|whats/i,
  buyerDocument: /cpf|cnpj|documento|doc_?number/i,
  utmSource: /utm_?source|origem|fonte/i,
  utmCampaign: /utm_?campaign|campanha/i,
  productExternalId: /produto_?id|product_?id|id.*produto/i,
};

export function sugerirMapeamento(cabecalho: string[]): Mapeamento {
  const m: Mapeamento = {};
  const usadas = new Set<number>();
  // Campo obrigatório escolhe primeiro, para não perder a coluna para um palpite fraco.
  const ordem = [...CAMPOS].sort((a, b) => Number(b.obrigatorio) - Number(a.obrigatorio));
  for (const campo of ordem) {
    const i = cabecalho.findIndex((c, idx) => !usadas.has(idx) && PISTAS[campo.id].test(c.trim()));
    if (i >= 0) { m[campo.id] = i; usadas.add(i); }
  }
  return m;
}

const STATUS_CSV: [RegExp, SaleStatus][] = [
  [/aprovad|pago|paid|complet|efetiv|approved/i, "aprovada"],
  [/reembols|refund|estorn/i, "reembolsada"],
  [/chargeback|contesta/i, "chargeback"],
  [/cancel/i, "cancelada"],
  [/recus|refus|negad|declin|falh/i, "recusada"],
  [/pendent|aguard|pending|process/i, "pendente"],
];

function lerStatus(v: string): SaleStatus {
  for (const [re, s] of STATUS_CSV) if (re.test(v)) return s;
  // Sem coluna de status, a planilha costuma listar só venda concluída.
  return v.trim() === "" ? "aprovada" : "pendente";
}

export type LinhaLida = { sale: NormalSale | null; erro: string | null; linha: number };

export function lerLinhas(linhas: string[][], mapa: Mapeamento, platform: Platform): LinhaLida[] {
  const pegar = (l: string[], c: Campo) => {
    const i = mapa[c];
    return i === undefined ? "" : (l[i] ?? "").trim();
  };

  return linhas.map((l, n) => {
    const numero = n + 2;   // +1 do cabeçalho, +1 porque planilha conta de 1
    const orderId = pegar(l, "orderId");
    if (!orderId) return { sale: null, erro: "sem ID de pedido", linha: numero };

    const bruto = toCents(pegar(l, "gross"));
    if (bruto <= 0) return { sale: null, erro: "valor bruto inválido", linha: numero };

    const taxa = toCents(pegar(l, "fee"));
    const status = lerStatus(pegar(l, "status"));
    const pago = toIso(pegar(l, "paidAt"));
    const criado = toIso(pegar(l, "createdAt"));

    return {
      linha: numero, erro: null,
      sale: {
        platform, orderId,
        productExternalId: pegar(l, "productExternalId") || null,
        productName: cleanName(pegar(l, "productName")),
        grossCents: bruto, discountCents: 0, feeCents: taxa, partnerCents: 0, netCents: bruto - taxa,
        currency: "BRL",
        paymentMethod: pegar(l, "paymentMethod") || null,
        installmentCount: Number(pegar(l, "installments")) || 1,
        status, rawStatus: pegar(l, "status") || null,
        createdAt: criado ?? pago, paidAt: status === "aprovada" ? (pago ?? criado) : pago,
        refundedAt: status === "reembolsada" ? (pago ?? criado) : null,
        chargebackAt: status === "chargeback" ? (pago ?? criado) : null,
        canceledAt: status === "cancelada" ? (criado ?? pago) : null,
        utm: {
          source: pegar(l, "utmSource") || null, medium: null,
          campaign: pegar(l, "utmCampaign") || null, term: null, content: null,
        },
        financingStatus: null,
        buyer: {
          name: cleanName(pegar(l, "buyerName")),
          email: normalizeEmail(pegar(l, "buyerEmail")),
          phone: normalizePhone(pegar(l, "buyerPhone")),
          document: normalizeDocument(pegar(l, "buyerDocument")),
        },
        installments: [],
        origin: "csv",
      },
    };
  });
}
