// Forma única de uma venda, depois de normalizar Cakto, Kirvano, TMB e Zuptos.
export type Platform = "cakto" | "kirvano" | "tmb" | "zuptos" | "manual";

/** O nome que a plataforma tem na tela. */
export const NOME_PLATAFORMA: Record<Platform, string> = {
  cakto: "Cakto", kirvano: "Kirvano", tmb: "TMB", zuptos: "Zuptos", manual: "Manual",
};
export type Line = "MENTORIA" | "LTA" | "LTG" | "RATO_ADS" | "ADS_BORBA" | "PERSONA_ADS_BORBA" | "OUTROS" | "A_CLASSIFICAR";
export type SaleStatus = "aprovada" | "pendente" | "reembolsada" | "chargeback" | "cancelada" | "recusada";
export type Origin = "api" | "webhook" | "csv";

export type NormalInstallment = {
  number: number; externalId?: string | null; amountCents: number;
  dueAt?: string | null; paidAt?: string | null;
  status: "aberta" | "paga" | "atrasada" | "estornada" | "cancelada";
  estimated: boolean;
};

export type NormalSale = {
  platform: Platform;
  orderId: string;
  productExternalId: string | null; productName: string;
  grossCents: number; discountCents: number; feeCents: number;
  /** Comissão de coprodutor e afiliado: entrou, mas não é dele. */
  partnerCents: number;
  /** O que sobra para ele: bruto - taxa - parceiros. */
  netCents: number;
  currency: string;
  paymentMethod: string | null; installmentCount: number;
  status: SaleStatus; rawStatus: string | null;
  createdAt: string | null; paidAt: string | null;
  refundedAt: string | null; chargebackAt: string | null; canceledAt: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
  financingStatus: string | null;
  buyer: { name: string; email: string | null; phone: string | null; document: string | null };
  installments: NormalInstallment[];
  origin: Origin;
};

// --- normalizadores compartilhados -----------------------------------------

/** "33.00", 33, "R$ 1.234,56" -> centavos inteiros. */
export function toCents(value: unknown): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Math.round(value * 100);
  let s = String(value).trim().replace(/[R$\s ]/g, "");
  // "1.234,56" (pt-BR) vs "1234.56" (API). A vírgula decide.
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export const normalizeEmail = (v: unknown) => {
  const s = String(v ?? "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
};

/** Telefone BR em E.164. Devolve null quando não dá para confiar. */
export function normalizePhone(v: unknown): string | null {
  let d = String(v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  // Sem código de país: assume BR quando tem 10 ou 11 dígitos (DDD + número).
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 12 || d.length > 15) return null;
  return `+${d}`;
}

/** Só dígitos. CPF (11) ou CNPJ (14); outro tamanho não serve como chave. */
export function normalizeDocument(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length === 11 || d.length === 14 ? d : null;
}

export const cleanName = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 160);

/** Data em ISO, ou null. Aceita ISO e "DD/MM/AAAA HH:MM:SS" (TMB). */
export function toIso(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (br) {
    const [, d, m, y, hh = "00", mm = "00", ss = "00"] = br;
    const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}-03:00`;
    const t = new Date(iso);
    return Number.isFinite(t.getTime()) ? t.toISOString() : null;
  }
  const t = new Date(s);
  return Number.isFinite(t.getTime()) ? t.toISOString() : null;
}

/**
 * A regra da mentoria, nas duas plataformas:
 *
 *   TMB   — toda venda é mentoria. A plataforma só é usada para o boleto
 *           parcelado da mentoria, então produto novo lá já nasce MENTORIA.
 *   CAKTO — só é mentoria o produto classificado na linha Mentoria. Os outros
 *           produtos da Cakto (low ticket) não entram em receita de mentoria;
 *           ficam só na base de Compradores.
 *   KIRVANO — a mesma regra da Cakto, e de propósito: os produtos da Kirvano
 *           são os MESMOS, com os mesmos nomes, porque a migração os copiou
 *           um a um. Fosse outra regra, a mesma venda entraria numa linha na
 *           Cakto e noutra na Kirvano durante a convivência das duas.
 */
export function lineForPlatform(platform: Platform, name: string, priceCents?: number): Line {
  if (platform === "tmb") return "MENTORIA";
  const porNome = guessLine(name);
  /* O PREÇO decide o que o nome não entrega. Oferta nova de high ticket não
     costuma trazer "mentoria" no nome — "FE Acompanhamento Individual -
     AdsBorba", de R$ 3.719,19, é o caso que ensinou isto —, e produto que o
     catálogo deixa "a classificar" tem a venda barrada na porta do CRM. O
     teto do low ticket desta conta é R$ 345; acima de mil não há dúvida. */
  if (porNome === "A_CLASSIFICAR" && (priceCents ?? 0) >= 100_000) return "MENTORIA";
  return porNome;
}

/** Linha do produto a partir do nome, na Cakto. Palpite: o dono aprova. */
export function guessLine(name: string): Line {
  const n = name.toLowerCase();
  if (/rato\s*ads|ratoads|minera(ç|c)(õ|o)es/.test(n)) return "RATO_ADS";
  // "Mentoria - Figurinhas Lucrativas" é upsell de low ticket, não mentoria:
  // só é MENTORIA quando o nome traz mentoria junto da marca ou do LTA.
  if (/mentoria/.test(n) && /adsborba|ads borba|lta|ascens(ã|a)o/.test(n)) return "MENTORIA";
  if (/low ticket global|\bltg\b|global/.test(n)) return "LTG";
  if (/low ticket automatizado|\blta\b|megapack validado$|^megapack validado/.test(n)) return "LTA";
  return "A_CLASSIFICAR";
}
