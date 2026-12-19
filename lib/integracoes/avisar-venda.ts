// Aviso no celular quando entra venda.
//
// Mora aqui, e não na rota do webhook, porque venda entra por quatro caminhos
// (webhook da Cakto, sondagem da TMB, busca rápida e reconciliação diária) e o
// aviso tem de ser o mesmo nos quatro. O ponto em comum é o `upsertSale`.
//
// A trava que importa é a da recência: a primeira importação da conta passa
// por aqui com onze mil pedidos, e sem ela o celular receberia onze mil
// avisos. Só venda paga na última hora vira notificação.
import type { NormalSale } from "./tipos";
import { pushConfigurado } from "../push";
import { nomeCurto } from "../crm";
import { avisarComissoes, lerEstado } from "../comissao-aviso";

/** Venda paga há mais de 24 horas não é novidade; é importação atrasada.
 *
 *  Era UMA hora até 14/12, e isso matou o aviso de uma mentoria da TMB: o
 *  boleto compensou e a sondagem só trouxe a venda duas horas depois (a TMB
 *  atualiza status de boleto com atraso). O que segura a importação em massa
 *  não é a janela curta, é a TRANSIÇÃO: só avisa quem virou aprovada agora
 *  (`vendaMereceAviso`), e a `sale_commissions` não deixa o mesmo aviso sair
 *  duas vezes. */
export const JANELA = 24 * 3_600_000;

const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const moneyIn = (cents: number, moeda: string) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: moeda });

const PLATAFORMA: Record<string, string> = { cakto: "Cakto", kirvano: "Kirvano", tmb: "TMB", zuptos: "Zuptos" };

export function montarAviso(sale: NormalSale, emReal: { grossCents: number; originalCurrency: string | null; originalGrossCents: number | null }) {
  const valor = emReal.originalCurrency && emReal.originalGrossCents !== null
    ? `${moneyIn(emReal.originalGrossCents, emReal.originalCurrency)} ≈ ${money(emReal.grossCents)}`
    : money(emReal.grossCents);
  const quem = nomeCurto(sale.buyer.name);
  return {
    titulo: `Venda nova · ${valor}`,
    texto: [sale.productName || "Produto sem nome", quem, PLATAFORMA[sale.platform] ?? sale.platform]
      .filter(Boolean).join(" · "),
    url: "/",
    tag: "nexo-venda",
  };
}

/** `true` quando esta venda merece interromper alguém agora.
 *
 *  `virouAprovada`: a linha não existia, ou existia com outro status. Antes era
 *  só "criada agora", e boleto/Pix que nasce pendente e compensa depois (com a
 *  linha já existindo) nunca avisava ninguém. */
export function vendaMereceAviso(sale: NormalSale, virouAprovada: boolean, agora = Date.now()): boolean {
  if (!virouAprovada || sale.status !== "aprovada" || !sale.paidAt) return false;
  const pago = Date.parse(sale.paidAt);
  if (!Number.isFinite(pago)) return false;
  // Data no futuro é relógio errado da plataforma, não venda de amanhã.
  return pago <= agora + 60_000 && agora - pago <= JANELA;
}

/**
 * Manda o aviso, se for o caso. Nunca lança: push quebrado não pode impedir
 * uma venda de ser gravada.
 *
 * O aviso é PERSONALIZADO: cada pessoa recebe a comissão dela, calculada aqui
 * no servidor (`lib/comissao-aviso.ts`), e ninguém recebe o valor de ninguém.
 * O `avisarTodos` que havia aqui mandava o mesmo texto para todo aparelho.
 *
 * O documento do CRM só é lido quando a venda MERECE aviso — venda criada,
 * aprovada e paga na última hora. São algumas por semana; a primeira
 * importação, com onze mil pedidos, não passa por aqui nenhuma vez.
 */
export async function talvezAvisarVenda(
  sale: NormalSale,
  virouAprovada: boolean,
  emReal: { grossCents: number; originalCurrency: string | null; originalGrossCents: number | null },
  venda?: { saleId: string; operacaoCents: number; dealId: string | null },
) {
  if (!vendaMereceAviso(sale, virouAprovada) || !pushConfigurado() || !venda) return;
  try {
    const state = await lerEstado();
    if (!state) return;
    await avisarComissoes(state, {
      saleId: venda.saleId,
      operacaoCents: venda.operacaoCents,
      produto: sale.productName || "Mentoria",
      dealId: venda.dealId,
      // A bandeira do título sai daqui: venda em dólar leva a dos EUA.
      moedaOriginal: emReal.originalCurrency,
    });
  } catch { /* o card na tela do CRM continua aparecendo */ }
}
