// Converte venda em moeda estrangeira para real, pela cotação do dia da venda.
//
// Por que converter na entrada, e não na hora de mostrar: toda métrica do CRM
// soma `gross_cents` e `net_cents` direto no SQL, e nenhuma delas sabe de
// moeda. Com dólar guardado como dólar, uma venda de US$ 1.079,24 entrava no
// faturamento como R$ 1.079,24 — errava para baixo em R$ 5 mil numa venda só.
//
// A regra, então: **as colunas de dinheiro estão sempre em real.** A moeda de
// origem, o valor original e a cotação usada ficam guardados ao lado, para a
// tela poder mostrar "US$ 1.079,24 (≈ R$ 6.058,55)" e para a conta ser
// auditável depois.
//
// A cotação é a PTAX do Banco Central, de compra, do dia da venda. Compra
// porque é o lado que o banco paga por dólar recebido, que é o caso aqui
// (dinheiro entrando de fora). A diferença contra a de venda é de centavos
// numa venda de mil dólares, mas a conta tem de ter um lado declarado.
import { db } from "../d1";

const OLINDA = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)";

// Dias que a busca anda para trás procurando cotação. Fim de semana, feriado
// nacional e a janela antes das 13h (quando a PTAX do dia ainda não saiu) não
// têm cotação: a prática é usar a do último dia útil com cotação publicada.
// Dez dias cobrem qualquer emenda de feriado que exista no calendário.
const DIAS_PARA_TRAS = 10;

const TABELA = `CREATE TABLE IF NOT EXISTS integration_cache (
  chave TEXT PRIMARY KEY, valor TEXT NOT NULL, expira_em INTEGER NOT NULL)`;

export type Cotacao = {
  /** Reais por uma unidade da moeda. */
  taxa: number;
  /** Dia da cotação efetivamente usada, que pode ser anterior ao pedido. */
  dia: string;
};

/** "2026-11-12T07:44:00.947Z" -> "2026-11-12". */
export const soDia = (iso: string) => iso.slice(0, 10);

/** "2026-11-12" -> "11-12-2026", que é o formato que a Olinda aceita. */
function paraOlinda(dia: string): string {
  const [a, m, d] = dia.split("-");
  return `${m}-${d}-${a}`;
}

function diaAnterior(dia: string): string {
  const t = Date.parse(`${dia}T12:00:00Z`);
  return new Date(t - 86_400_000).toISOString().slice(0, 10);
}

/** Uma consulta à Olinda. `null` quando o dia não tem cotação publicada. */
async function buscarUmDia(dia: string): Promise<number | null> {
  const url = `${OLINDA}?@dataCotacao='${paraOlinda(dia)}'&$format=json`;
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`Banco Central devolveu ${r.status} para ${dia}.`);
  const j = (await r.json()) as { value?: { cotacaoCompra?: number }[] };
  const taxa = Number(j.value?.[0]?.cotacaoCompra ?? 0);
  return taxa > 0 ? taxa : null;
}

async function lerCache(dia: string): Promise<Cotacao | null> {
  try {
    await db().prepare(TABELA).run();
    const row = await db().prepare("SELECT valor, expira_em FROM integration_cache WHERE chave = ?")
      .bind(`ptax:${dia}`).first<{ valor: string; expira_em: number }>();
    if (!row || row.expira_em < Math.floor(Date.now() / 1000)) return null;
    const [taxa, usado] = row.valor.split("|");
    const n = Number(taxa);
    return n > 0 ? { taxa: n, dia: usado || dia } : null;
  } catch { return null; }
}

async function gravarCache(dia: string, c: Cotacao) {
  // Cotação de um dia que já fechou nunca muda: vale para sempre. Quando a
  // busca teve de recuar (o dia pedido ainda não tem PTAX), o cache é curto —
  // a cotação do próprio dia sai às 13h e a próxima reconciliação corrige.
  const definitiva = c.dia === dia;
  const expira = Math.floor(Date.now() / 1000) + (definitiva ? 10 * 365 * 86_400 : 6 * 3600);
  try {
    await db().prepare(TABELA).run();
    await db().prepare(
      `INSERT INTO integration_cache (chave, valor, expira_em) VALUES (?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, expira_em = excluded.expira_em`,
    ).bind(`ptax:${dia}`, `${c.taxa}|${c.dia}`, expira).run();
  } catch { /* cache é otimização: não pode derrubar a importação */ }
}

// A memória do isolate é o primeiro degrau, de graça, e some no fim da rodada.
const memoria = new Map<string, Cotacao>();

/**
 * PTAX de compra do dólar no dia pedido, recuando até achar dia com cotação.
 *
 * Devolve `null` quando o Banco Central não responde — e aí quem chamou decide
 * o que fazer, porque gravar venda em dólar como se fosse real é pior do que
 * não gravar o valor convertido.
 */
export async function cotacaoDolar(dia: string): Promise<Cotacao | null> {
  const naMemoria = memoria.get(dia);
  if (naMemoria) return naMemoria;

  const noBanco = await lerCache(dia);
  if (noBanco) { memoria.set(dia, noBanco); return noBanco; }

  let alvo = dia;
  for (let i = 0; i <= DIAS_PARA_TRAS; i++) {
    let taxa: number | null = null;
    try { taxa = await buscarUmDia(alvo); } catch { return null; }
    if (taxa) {
      const c: Cotacao = { taxa, dia: alvo };
      memoria.set(dia, c);
      await gravarCache(dia, c);
      return c;
    }
    alvo = diaAnterior(alvo);
  }
  return null;
}

export type Convertido = {
  grossCents: number; discountCents: number; feeCents: number;
  partnerCents: number; netCents: number;
  currency: string;
  originalCurrency: string | null;
  originalGrossCents: number | null;
  originalNetCents: number | null;
  fxRate: number | null;
  fxDate: string | null;
};

/**
 * Passa os valores de uma venda para real, quando ela não nasceu em real.
 *
 * Venda em real volta inalterada e sem nenhuma consulta: é o caso de 99,6% da
 * base, e não pode pagar o preço de uma chamada de rede.
 */
export async function converterParaReal(sale: {
  grossCents: number; discountCents: number; feeCents: number;
  partnerCents: number; netCents: number; currency: string;
  paidAt: string | null; createdAt: string | null;
}): Promise<Convertido> {
  const moeda = (sale.currency || "BRL").toUpperCase();
  const emReal: Convertido = {
    grossCents: sale.grossCents, discountCents: sale.discountCents, feeCents: sale.feeCents,
    partnerCents: sale.partnerCents, netCents: sale.netCents, currency: "BRL",
    originalCurrency: null, originalGrossCents: null, originalNetCents: null, fxRate: null, fxDate: null,
  };
  if (moeda === "BRL") return emReal;
  // Só o dólar tem fonte oficial ligada aqui. Outra moeda entraria com cotação
  // inventada, então fica com os valores como vieram e a moeda declarada —
  // visivelmente estrangeira na tela, em vez de silenciosamente errada no total.
  if (moeda !== "USD") return { ...emReal, currency: moeda, originalCurrency: moeda };

  const dia = soDia(sale.paidAt || sale.createdAt || new Date().toISOString());
  const c = await cotacaoDolar(dia);
  if (!c) return { ...emReal, currency: moeda, originalCurrency: moeda };

  const r = (cents: number) => Math.round(cents * c.taxa);
  return {
    grossCents: r(sale.grossCents), discountCents: r(sale.discountCents), feeCents: r(sale.feeCents),
    partnerCents: r(sale.partnerCents), netCents: r(sale.netCents),
    currency: "BRL",
    originalCurrency: moeda,
    originalGrossCents: sale.grossCents,
    originalNetCents: sale.netCents,
    fxRate: c.taxa,
    fxDate: c.dia,
  };
}
