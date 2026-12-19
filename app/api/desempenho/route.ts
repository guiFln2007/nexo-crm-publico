// Desempenho da equipe. Só o dono e quem tem papel de Administrador.
//
// A conta mora em lib/desempenho (função pura, testada). Aqui entram três
// coisas: quem pode ver, qual período, e o líquido das vendas, que o documento
// do CRM não guarda — ele vive na tabela `sales`.
//
// O recorte é FEITO AQUI, no servidor. Esconder a tela de SDR e closer e
// deixar o endpoint aberto seria o mesmo buraco que `lib/telas.ts` existe para
// fechar: esta é a tela onde uma pessoa vê o número de todas as outras.
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { calcularDesempenho } from "@/lib/desempenho";
import { calcularComissoes } from "@/lib/comissao";
import { depoisDoReset, semArquivados } from "@/lib/reset";
import { ehAdmin } from "@/lib/telas";
import { db } from "@/lib/d1";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const DIA = 86_400_000;
const soData = (v: string | null, padrao: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? (v as string) : padrao);

/**
 * O dinheiro das vendas amarradas a um lead, nos DOIS números que a tela usa.
 *
 * `net_cents` é a coluna "Líquido": a fatia do dono depois da divisão com os
 * coprodutores. Não é `gross_cents` porque bruto inclui a taxa da plataforma e
 * a parte de quem mais divide a venda — numa mentoria da Cakto dividida
 * 50/25/25 o bruto é quase o dobro do que entrou, e um ranking montado em cima
 * disso premiaria o número errado.
 *
 * `net_cents + partner_cents` é o CAIXA DA OPERAÇÃO, e é a base da comissão: é
 * o bolo que a operação reparte, o mesmo `daOperacao` do card de caixa do
 * dashboard. Comissionar sobre `net_cents` sozinho pagaria menos do que o
 * combinado justamente nas vendas divididas.
 *
 * Arquivada fica de fora: ela foi tirada do faturamento de propósito.
 */
async function dinheiroDosLeads(de: string, ate: string) {
  const { results } = await db().prepare(
    `SELECT id, deal_id, net_cents, partner_cents, paid_at
       FROM sales
      WHERE deal_id IS NOT NULL AND deal_id <> ''
        AND archived_at IS NULL
        AND status = 'aprovada'
        AND paid_at IS NOT NULL AND paid_at >= ? AND paid_at <= ?`,
  ).bind(`${de}T00:00:00.000Z`, `${ate}T23:59:59.999Z`).all<Record<string, unknown>>();

  return results.map((r) => ({
    saleId: String(r.id ?? ""),
    dealId: (r.deal_id as string | null) ?? null,
    netCents: Number(r.net_cents ?? 0),
    operacaoCents: Number(r.net_cents ?? 0) + Number(r.partner_cents ?? 0),
    paidAt: (r.paid_at as string | null) ?? null,
  }));
}

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    const { actor, state } = ctx;

    // Gestor vê a tela de Experimentos, mas não esta: aqui está o número
    // individual de cada pessoa da equipe.
    if (!ehAdmin(actor)) return json({ error: "Só o dono e o administrador veem o desempenho da equipe." }, 403);

    const url = new URL(request.url);
    const hoje = new Date().toISOString().slice(0, 10);
    const trintaDias = new Date(Date.now() - 30 * DIA).toISOString().slice(0, 10);
    const de = soData(url.searchParams.get("de"), trintaDias);
    const ate = soData(url.searchParams.get("ate"), hoje);
    const operacao = url.searchParams.get("operacao") || undefined;

    if (operacao && !actor.isOwner && !actor.projects.includes(operacao)) {
      return json({ error: "Operação fora do seu acesso." }, 403);
    }
    // Período invertido devolve tabela vazia sem dizer por quê; melhor recusar.
    if (de > ate) return json({ error: "A data inicial é depois da final." }, 400);

    const vendas = await dinheiroDosLeads(de, ate);

    /* DOIS ESTADOS, de propósito.
       As CONTAGENS usam `depoisDoReset`: o reset de 25/11 existe para que o
       closer não abra o painel e veja call de teste, e ele corta o que nasceu
       antes do início da operação — lead de outubro que fechou hoje não é
       mérito de ninguém nesta contagem.
       A COMISSÃO usa `semArquivados`: tira o card de teste (que é mentira
       mesmo) e NÃO corta por data. Comissão é o que alguém recebe, e em 27/11
       o corte do reset zerava as 15 vendas de novembro amarradas a lead —
       R$ 60.000,00 de caixa que a equipe trabalhou virando R$ 0,00 na tela, sem
       dizer por quê. Reset de métrica não pode apagar pagamento; é o mesmo
       princípio que já mantém a venda fora do reset (`lib/reset.ts`). */
    const paraComissao = vendas
      .filter((v) => v.dealId)
      .map((v, i) => ({
        saleId: v.saleId || `${v.dealId}:${v.paidAt}:${i}`,
        dealId: v.dealId as string,
        paidAt: v.paidAt as string,
        operacaoCents: v.operacaoCents,
      }));
    const comissoes = calcularComissoes(semArquivados(state), paraComissao);

    return json(calcularDesempenho(depoisDoReset(state), vendas, { de, ate, operacao }, comissoes));
  } catch (e) {
    const m = e instanceof Error ? e.message : "Erro inesperado.";
    if (m === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
    if (m === "TELA_NEGADA") return json({ error: "Tela indisponível para o seu acesso." }, 403);
    return json({ error: m }, 400);
  }
}
