// Aviso no celular da venda que NÃO veio de plataforma.
//
// A venda da Cakto, da Kirvano e da TMB avisa pelo `upsertSale` (ver
// `lib/integracoes/avisar-venda.ts`). A venda feita na mão não passa por lá:
// ela mora no documento do CRM, e até 14/12 não avisava ninguém. São dois
// caminhos:
//
//   - `venda.registrar` — o "Adicionar venda" de um lead em WIN (Pix, venda
//     por fora, qualquer fechamento sem plataforma);
//   - `call.resultado` com WIN — o closer fecha e informa o valor declarado.
//
// A regra do dono: toda venda gera aviso PARA O DONO e PARA O CLOSER DO CARD,
// com produto e valor. Inclusive quando quem lançou é um dos dois: o dono quer
// o aviso de toda venda no bolso, e é o mesmo aviso que chegaria da
// plataforma.
//
// Sem comissão no texto: a venda manual não tem linha em `sales` (ver
// CLAUDE.md, "O valor do WIN é provisório"), então não há repartição
// conferida para mostrar. Vai o valor, que a equipe já vê no CRM.
import { avisarPessoa, pushConfigurado } from "./push";
import { bandeiraDa } from "./comissao-texto";
import { contactOf, money, nomeCurto, type Deal, type State } from "./crm";

/** `centavos`, como todo dinheiro do documento do CRM. */
export type VendaManual = { deal: Deal; centavos: number; tipo: "lancada" | "win" };

/**
 * Qual venda manual acabou de entrar, comparando o que foi GRAVADO.
 *
 * Mesmo princípio do `callQueMudou`: o payload diz o que foi pedido, o estado
 * diz o que aconteceu.
 */
export function vendaManualQueEntrou(antes: State, depois: State): VendaManual | null {
  const jaHavia = new Set((antes.sales ?? []).map((v) => v.id));
  for (const v of depois.sales ?? []) {
    if (jaHavia.has(v.id) || v.status !== "Ativa") continue;
    const deal = depois.deals.find((d) => d.id === v.dealId);
    if (deal) return { deal, centavos: Number(v.amount ?? 0), tipo: "lancada" };
  }
  for (const d of depois.deals) {
    if (d.stage !== "won") continue;
    const velho = antes.deals.find((x) => x.id === d.id);
    if (!velho || velho.stage === "won") continue;
    if (Number(d.value ?? 0) > 0) return { deal: d, centavos: Number(d.value), tipo: "win" };
  }
  return null;
}

/** Quem recebe: o dono e o closer do card, cada e-mail uma vez só. */
export function destinatarios(state: State, deal: Deal): string[] {
  const emails = new Set<string>();
  for (const id of [state.ownerId, deal.closerId]) {
    const m = (state.members ?? []).find((x) => x.id === id);
    const email = (m?.email ?? "").trim().toLowerCase();
    if (email) emails.add(email);
  }
  return [...emails];
}

export function textoDaVendaManual(state: State, venda: VendaManual) {
  const { deal } = venda;
  const produto = deal.product || "Mentoria";
  const lead = nomeCurto(contactOf(state, deal)?.name ?? "") || "Lead";
  const closer = (state.members ?? []).find((m) => m.id === deal.closerId)?.name;
  const rotulo = venda.tipo === "win" ? "WIN" : "Venda lançada";
  return {
    titulo: `Venda aprovada! | ${produto} ${bandeiraDa("BRL")}`,
    texto: [money(venda.centavos), lead, closer ? `${rotulo} por ${closer.split(" ")[0]}` : rotulo]
      .join(" · "),
  };
}

/** Manda. Nunca lança: a venda já está gravada. */
export async function avisarVendaManual(state: State, venda: VendaManual) {
  if (!pushConfigurado()) return { enviados: 0, pessoas: 0, motivo: "push não configurado" };
  const { titulo, texto } = textoDaVendaManual(state, venda);
  const para = destinatarios(state, venda.deal);
  let enviados = 0;
  for (const email of para) {
    try {
      const r = await avisarPessoa(email, {
        titulo, texto, url: `/?lead=${venda.deal.id}`,
        // Tag única: no iOS aviso numa tag já usada substitui o anterior CALADO.
        tag: `nexo-venda-manual-${venda.deal.id}-${Date.now()}`,
      });
      enviados += r.enviados;
    } catch { /* um aparelho fora do ar não impede os outros */ }
  }
  return { enviados, pessoas: para.length };
}
